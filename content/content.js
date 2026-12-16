// content/content.js - POS CTV Price Extension (Pure Number Format, No 'đ')

(function () {
  'use strict';

  // Ignore non-POS third-party widgets and support iframes (misacdn, zalo, facebook, etc.)
  if (window.location.hostname.includes('misacdn.net') || 
      window.location.hostname.includes('facebook.com') || 
      window.location.hostname.includes('google.com') ||
      window.location.hostname.includes('zalo.me')) {
    return;
  }

  if (window.__CTV_EXTENSION_LOADED__) return;
  window.__CTV_EXTENSION_LOADED__ = true;

  console.log('[CTV POS Extension] Active on POS.');

  let ctvPricesCache = {};
  let isEnabled = true;
  let isProcessing = false;
  let debounceTimer = null;

  // Remove any legacy floating summary cards
  const legacyCard = document.getElementById('ctv-summary-card');
  if (legacyCard) legacyCard.remove();

  // Known Size regex: removes trailing size like -L, -M, -S, -XL, -2XL, -38, -39, etc.
  const KNOWN_SIZE_REGEX = /[-_/. ]+(?:XS|XXS|S|M|L|XL|XXL|2XL|3XL|4XL|5XL|XXXL|FS|FREE|FREESIZE|\d{2})(?:\s*)$/i;

  /**
   * Normalize SKU: Keeps Product Code + Color, strips Size
   * DCC01-DE-L -> DCC01-DE
   */
  function normalizeSkuKey(rawSku) {
    if (!rawSku) return '';
    let clean = String(rawSku).trim().toUpperCase();
    clean = clean.replace(/^[[({\s]+|[\])}\s]+$/g, '');

    if (KNOWN_SIZE_REGEX.test(clean)) {
      clean = clean.replace(KNOWN_SIZE_REGEX, '');
    } else {
      const parts = clean.split(/[-_]/);
      if (parts.length >= 3) {
        const lastPart = parts[parts.length - 1];
        if (/^(?:[A-Z0-9]{1,3}|\d+)$/i.test(lastPart)) {
          parts.pop();
          clean = parts.join('-');
        }
      }
    }
    return clean;
  }

  function parsePriceInput(inputStr) {
    if (!inputStr) return 0;
    let str = String(inputStr).trim().toLowerCase().replace(/,/g, '.');

    const trKMatch = str.match(/^(\d+)tr(\d+)$/);
    if (trKMatch) {
      const millions = parseInt(trKMatch[1], 10);
      let rest = trKMatch[2];
      if (rest.length === 1) rest += '00000';
      else if (rest.length === 2) rest += '0000';
      else if (rest.length === 3) rest += '000';
      return millions * 1000000 + parseInt(rest, 10);
    }

    const trMatch = str.match(/^([\d.]+)\s*(?:tr|trieu|m)$/);
    if (trMatch) {
      return Math.round(parseFloat(trMatch[1]) * 1000000);
    }

    const kMatch = str.match(/^([\d.]+)\s*k$/);
    if (kMatch) {
      return Math.round(parseFloat(kMatch[1]) * 1000);
    }

    const cleanNum = str.replace(/[^\d]/g, '');
    return cleanNum ? parseInt(cleanNum, 10) : 0;
  }

  function formatVND(num) {
    if (!num || num === 0) return '0';
    return num.toLocaleString('vi-VN');
  }

  function escapeHtml(str) {
    if (str == null) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  async function loadStorageData() {
    try {
      if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
        const data = await chrome.storage.local.get(['ctvPrices', 'settings']);
        ctvPricesCache = data.ctvPrices || {};
        if (data.settings) {
          isEnabled = data.settings.enabled !== false;
        }
      }
    } catch (e) {
      console.warn('[CTV Extension] Storage error:', e);
    }
    processPosDOM();
  }

  async function saveSkuPrice(normalizedSku, newPrice) {
    if (!normalizedSku) return;
    ctvPricesCache[normalizedSku] = newPrice;

    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      try {
        const data = await chrome.storage.local.get('ctvPrices');
        const prices = data.ctvPrices || {};
        prices[normalizedSku] = newPrice;
        await chrome.storage.local.set({ ctvPrices: prices });
      } catch (e) {
        console.warn('[CTV Extension] Save error:', e);
      }
    }

    updateAllBadgesWithSku(normalizedSku, newPrice);
  }

  /**
   * Main scan function: strictly target actual product rows, NEVER headers
   */
  function processPosDOM() {
    if (!isEnabled || isProcessing) return;
    isProcessing = true;

    try {
      const skuElements = document.querySelectorAll('.product-sku, [class*="product-sku"]');

      skuElements.forEach(skuEl => {
        const rawSku = skuEl.innerText.trim();
        if (!rawSku) return;

        // Skip header words
        const upper = rawSku.toUpperCase();
        if (upper === 'SKU' || upper === 'MÃ' || upper === 'MÃ HÀNG' || upper === 'MÃ SKU' || upper === 'MÃ SP') {
          return;
        }

        // Find the row container
        const row = skuEl.closest('.product-wrap-more-parent, [class*="product-wrap"]') || skuEl.parentElement;
        if (!row) return;

        // Check if row is a header row
        if (row.classList.contains('header') || row.closest('thead') || row.classList.contains('title') || row.classList.contains('product-header')) {
          return;
        }

        // Find unit price element
        const unitPriceEl = row.querySelector('.product-unitprice, [class*="product-unitprice"]');
        if (!unitPriceEl) return;

        // Ensure this unitprice element is in an actual product row (has money input or price text)
        const hasMoneyInput = unitPriceEl.querySelector('input, .misa-input-money, .q-field, [class*="money"]');
        if (!hasMoneyInput && unitPriceEl.innerText.trim().toLowerCase().includes('đơn giá')) {
          const stray = unitPriceEl.querySelector('.ctv-price-container');
          if (stray) stray.remove();
          return;
        }

        const normalizedSku = normalizeSkuKey(rawSku);
        if (!normalizedSku) return;

        row.setAttribute('data-ctv-sku', normalizedSku);

        // Align unitprice flex column
        unitPriceEl.style.display = 'flex';
        unitPriceEl.style.flexDirection = 'column';
        unitPriceEl.style.alignItems = 'flex-end';
        unitPriceEl.style.justifyContent = 'center';

        let container = unitPriceEl.querySelector('.ctv-price-container');
        if (!container) {
          container = document.createElement('div');
          container.className = 'ctv-price-container';
          unitPriceEl.appendChild(container);
        }

        const currentRendered = container.getAttribute('data-rendered-sku');
        if (currentRendered !== normalizedSku || !container.querySelector('.ctv-price-badge, .ctv-inline-editor-wrap')) {
          container.setAttribute('data-rendered-sku', normalizedSku);
          renderPriceBadge(container, normalizedSku);
        }
      });

      // Clean up any stray badges inside table headers
      document.querySelectorAll('th .ctv-price-container, .header .ctv-price-container, .product-header .ctv-price-container').forEach(el => el.remove());
    } catch (err) {
      console.warn('[CTV Extension] Error:', err);
    } finally {
      isProcessing = false;
    }
  }

  /**
   * Render clean badge with no 'đ'
   */
  function renderPriceBadge(container, normalizedSku) {
    const currentPrice = ctvPricesCache[normalizedSku] || 0;
    const isZero = currentPrice === 0;

    container.innerHTML = `
      <div class="ctv-price-badge ${isZero ? 'ctv-zero' : ''}" title="Click vào để sửa giá CTV cho mã: ${normalizedSku}">
        <span class="ctv-badge-label">CTV:</span>
        <span class="ctv-price-val">${isZero ? '0' : formatVND(currentPrice)}</span>
      </div>
    `;

    const badge = container.querySelector('.ctv-price-badge');
    badge.addEventListener('click', (e) => {
      e.stopPropagation();
      e.preventDefault();
      openInlineEditor(container, normalizedSku, currentPrice);
    });
  }

  /**
   * Inline editor when clicking badge
   */
  function openInlineEditor(container, normalizedSku, currentPrice) {
    const defaultValue = currentPrice > 0 ? currentPrice : '';

    container.innerHTML = `
      <div class="ctv-inline-editor-wrap">
        <input type="text" class="ctv-inline-input" placeholder="Nhập giá..." value="${defaultValue}" />
      </div>
    `;

    const input = container.querySelector('.ctv-inline-input');
    input.focus();
    input.select();

    // Real-time thousand separator formatting while typing (3000 -> 3.000)
    input.addEventListener('input', () => {
      const val = input.value;
      // If user typed shorthand like 'k', 'tr', don't format with dots
      if (/[a-zA-Z]/.test(val)) return;

      const cleanDigits = val.replace(/[^\d]/g, '');
      if (!cleanDigits) {
        input.value = '';
        return;
      }

      const num = parseInt(cleanDigits, 10);
      if (!isNaN(num)) {
        input.value = num.toLocaleString('vi-VN');
      }
    });

    let isSaved = false;

    const handleSave = async () => {
      if (isSaved) return;
      isSaved = true;
      const rawVal = input.value.trim();
      const newPrice = parsePriceInput(rawVal);

      await saveSkuPrice(normalizedSku, newPrice);

      renderPriceBadge(container, normalizedSku);
      const newBadge = container.querySelector('.ctv-price-badge');
      if (newBadge) newBadge.classList.add('ctv-just-saved');
    };

    const handleCancel = () => {
      if (isSaved) return;
      isSaved = true;
      renderPriceBadge(container, normalizedSku);
    };

    input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') {
        e.preventDefault();
        handleSave();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        handleCancel();
      }
    });

    input.addEventListener('blur', () => {
      setTimeout(() => {
        if (!isSaved) handleSave();
      }, 150);
    });
  }

  function updateAllBadgesWithSku(normalizedSku, newPrice) {
    const allContainers = document.querySelectorAll(`[data-rendered-sku="${normalizedSku}"]`);
    allContainers.forEach(container => {
      renderPriceBadge(container, normalizedSku);
      const badge = container.querySelector('.ctv-price-badge');
      if (badge) badge.classList.add('ctv-just-saved');
    });
  }

  // ==========================================================================
  // ANTI-DUPLICATE ORDER CHECKER (ENGINE & UI)
  // ==========================================================================

  let recentOrdersCache = [];
  let lastFetchTime = 0;
  let isCheckingDuplicate = false;

  /**
   * Extract current Customer/CTV Name from POS DOM
   */
  function extractCurrentCustomerFromDOM() {
    const customerEl = document.querySelector(
      '[name="search-customer-input"] .text-weight-bold, ' +
      '.customer-search .text-weight-bold, ' +
      '.misa-side-bar-guest .text-weight-bold, ' +
      '.tool-guest .text-weight-bold, ' +
      '.customer-name, [class*="customer-name"]'
    );
    if (customerEl) {
      const text = customerEl.innerText.trim();
      if (text && !text.toLowerCase().includes('tìm kiếm') && !text.toLowerCase().includes('khách lẻ')) {
        return text;
      }
    }
    return '';
  }

  /**
   * Extract current product SKUs & names from POS DOM
   */
  function extractCurrentProductsFromDOM() {
    const rows = document.querySelectorAll(
      '.one-row-product, [class*="one-row-product"], ' +
      '.pos-table tbody tr, tbody tr'
    );
    const products = [];

    rows.forEach(row => {
      // Skip header rows
      if (row.closest('thead') || row.classList.contains('header') || row.innerText.includes('Hàng hóa') || row.innerText.includes('Đơn giá')) {
        return;
      }

      // Find SKU element
      const skuEl = row.querySelector('.product-sku, [class*="product-sku"], .sku-cell, [class*="sku"]');
      let rawSku = skuEl ? skuEl.innerText.trim() : '';

      // If not directly in sku element, search in text
      if (!rawSku) {
        const text = row.innerText.trim();
        const skuMatch = text.match(/([A-Z0-9]{3,}-[A-Z0-9]+(?:-[A-Z0-9]+)?)/i);
        if (skuMatch) rawSku = skuMatch[1];
      }

      if (!rawSku || rawSku.toUpperCase() === 'SKU') return;

      const normalizedSku = normalizeSkuKey(rawSku);
      
      // Find Product name
      const nameEl = row.querySelector('.product-cell, [class*="product-name"], [class*="item-name"]');
      const name = nameEl ? nameEl.innerText.trim() : '';

      // Find Quantity
      const qtyEl = row.querySelector('[class*="quantity"], [class*="col-sl"], input[type="number"]');
      let qty = 1;
      if (qtyEl) {
        const qVal = parseFloat(qtyEl.value || qtyEl.innerText);
        if (!isNaN(qVal) && qVal > 0) qty = qVal;
      }

      products.push({
        rawSku: rawSku,
        normalizedSku: normalizedSku,
        name: name || rawSku,
        qty: qty
      });
    });

    return products;
  }

  /**
   * Clean string for fuzzy matching (CTV - Chiến -> chien)
   */
  function cleanCustomerName(name) {
    if (!name) return '';
    return name
      .toLowerCase()
      .replace(/^ctv\s*[-_:]*\s*/i, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  /**
   * Helper to extract active auth credentials and backend path dynamically
   */
  const authStorages = [];
  try { authStorages.push(window.sessionStorage); } catch (_) {}
  try { authStorages.push(window.localStorage); } catch (_) {}
  const authResolver = window.CTVAuthContext.createResolver({ location: window.location, storages: authStorages });
  window.addEventListener('message', (event) => {
    if (event.source !== window || event.origin !== window.location.origin || !event.data ||
        event.data.type !== '__CTV_SESSION_CONTEXT__') return;
    authResolver.observe(event.data.payload);
  });
  // MAIN script may already have observed the first POS request before this listener loaded.
  window.postMessage({ type: '__CTV_REQUEST_SESSION_CONTEXT__' }, window.location.origin);

  function getAuthCredentials() {
    const creds = authResolver.resolve();
    // All existing API paths must stop instead of sending incomplete/wrong account context.
    if (!creds.ready) {
      throw new Error('Chưa đọc được phiên MISA hiện tại. Vui lòng đăng nhập, mở danh sách hóa đơn trên MISA rồi thử lại.');
    }
    return creds;
  }

  /**
   * Fetch recent invoices from native POS API (Last 12 hours)
   */
  async function fetchRecentOrdersFromAPI(forceRefresh = false) {
    const now = Date.now();
    // Cache for 45 seconds unless forced
    if (!forceRefresh && recentOrdersCache.length > 0 && (now - lastFetchTime) < 45000) {
      return recentOrdersCache;
    }

    try {
      const creds = getAuthCredentials();
      if (!creds.token) {
        return recentOrdersCache;
      }

      // Compute 12 hours ago with +07:00 timezone
      const past12h = new Date(now - 12 * 60 * 60 * 1000);
      const pad = (n) => String(n).padStart(2, '0');
      const fromDate = `${past12h.getFullYear()}-${pad(past12h.getMonth() + 1)}-${pad(past12h.getDate())}T${pad(past12h.getHours())}:${pad(past12h.getMinutes())}:${pad(past12h.getSeconds())}+07:00`;
      const toDate = `${new Date().getFullYear()}-${pad(new Date().getMonth() + 1)}-${pad(new Date().getDate())}T23:59:59.999+07:00`;

      // Call native POS API SaInvoice/pagging
      const payload = {
        StorePagging: 2,
        page: 1,
        PaggingDatas: [
          { ObjectName: "fromDate", ObjectValue: fromDate, ObjectType: 5 },
          { ObjectName: "toDate", ObjectValue: toDate, ObjectType: 5 },
          { ObjectName: "BranchID", ObjectValue: creds.branchId, ObjectType: 6 },
          { ObjectName: "TypeSort", ObjectValue: 1, ObjectType: 7 },
          { ObjectName: "cashierID", ObjectValue: "00000000-0000-0000-0000-000000000000", ObjectType: 6 },
          { ObjectName: "employeeID", ObjectValue: "00000000-0000-0000-0000-000000000000", ObjectType: 6 },
          { ObjectName: "isCheckByTaxAccountant", ObjectValue: "false", ObjectType: 3 },
          { ObjectName: "listTagID", ObjectValue: "", ObjectType: 1 }
        ],
        Limit: 100,
        Filter: "",
        Sort: JSON.stringify([{ property: "RefDate", direction: "DESC" }])
      };

      const res = await fetch(`${window.location.origin}/salecloud/${creds.backend}/api/v1/SaInvoice/pagging`, {
        method: "POST",
        credentials: "include",
        headers: {
          "accept": "application/json, text/plain, */*",
          "authorization": `Bearer ${creds.token}`,
          "companycode": creds.companyCode,
          "content-type": "application/json",
          "x-misa-branchid": creds.branchId,
          "x-misa-userid": creds.userId,
          "x-misa-username": creds.userName
        },
        body: JSON.stringify(payload)
      });

      if (!res.ok) return recentOrdersCache;

      const result = await res.json();

      if (result.Success && Array.isArray(result.Data)) {
        recentOrdersCache = result.Data;
        lastFetchTime = now;
        updateFloatingBadgeCount(recentOrdersCache.length);
        return recentOrdersCache;
      }
    } catch (err) {
      // Silently ignore network failures to avoid console alerts
    }

    return recentOrdersCache;
  }

  /**
   * Fetch invoice details (SKU line items) for a specific RefID
   */
  async function fetchInvoiceDetails(refId) {
    try {
      const creds = getAuthCredentials();
      if (!creds.token) return [];

      const res = await fetch(`${window.location.origin}/salecloud/${creds.backend}/api/v1/SAInvoice/getdetail?refId=${refId}`, {
        method: "GET",
        credentials: "include",
        headers: {
          "accept": "application/json, text/plain, */*",
          "authorization": `Bearer ${creds.token}`,
          "companycode": creds.companyCode,
          "x-misa-branchid": creds.branchId,
          "x-misa-userid": creds.userId,
          "x-misa-username": creds.userName
        }
      });

      if (!res.ok) return [];
      const result = await res.json();
      if (result.Success && result.Data && Array.isArray(result.Data.SAInvoiceDetails)) {
        return result.Data.SAInvoiceDetails;
      }
    } catch (e) {}
    return [];
  }

  /**
   * Main Check Function: Compares current POS DOM with Recent Orders
   */
  async function checkDuplicateOrderOnPOS() {
    if (isCheckingDuplicate) return;
    isCheckingDuplicate = true;

    const btn = document.getElementById('ctv-btn-above-pay') || document.getElementById('ctv-btn-check-dup');
    if (btn) {
      btn.classList.add('loading');
      btn.innerHTML = `<span>🔄 ĐANG KIỂM TRA...</span>`;
    }

    try {
      const currentCustomer = extractCurrentCustomerFromDOM();
      const currentProducts = extractCurrentProductsFromDOM();

      if (!currentCustomer && currentProducts.length === 0) {
        showPosToast('Vui lòng chọn CTV và thêm sản phẩm trước khi kiểm tra!', 'warning');
        return;
      }

      if (currentProducts.length === 0) {
        showPosToast('Chưa có sản phẩm nào trên đơn hàng!', 'warning');
        return;
      }

      // Fetch fresh orders (12h)
      const orders = await fetchRecentOrdersFromAPI(true);

      const cleanCurrCust = cleanCustomerName(currentCustomer);
      const currSkus = currentProducts.map(p => p.normalizedSku);

      // 1. Filter invoices of this customer
      const candidateInvoices = orders.filter(inv => {
        const itemCust = cleanCustomerName(inv.CustomerName);
        return cleanCurrCust && itemCust && (
          itemCust.includes(cleanCurrCust) || cleanCurrCust.includes(itemCust)
        );
      });

      const duplicateOrders = [];

      // 2. For each candidate invoice, fetch details and check SKU match
      for (const inv of candidateInvoices) {
        const details = await fetchInvoiceDetails(inv.RefID);
        const matchingItems = [];

        details.forEach(item => {
          const itemNormSku = normalizeSkuKey(item.SKUCode);
          if (currSkus.includes(itemNormSku)) {
            matchingItems.push({
              name: item.InventoryItemName || item.SKUCode,
              sku: item.SKUCode,
              qty: item.Quantity || 1
            });
          }
        });

        if (matchingItems.length > 0) {
          duplicateOrders.push({
            refNo: inv.RefNo,
            customer: inv.CustomerName,
            tel: inv.CustomerTel || '',
            staff: inv.CashierName || inv.EmployeeName || 'Nhân viên',
            time: new Date(inv.RefDate).toLocaleString('vi-VN'),
            items: matchingItems
          });
        }
      }

      if (duplicateOrders.length > 0) {
        // Show Red Warning Modal
        showDuplicateWarningModal(currentCustomer, duplicateOrders);
      } else {
        // Show Success Toast
        showPosToast(`ĐƠN MỚI HỢP LỆ! Chưa có đơn nào của CTV [${currentCustomer || 'này'}] trong 12h qua.`, 'success');
      }
    } catch (err) {
      showPosToast('Lỗi khi kiểm tra: ' + err.message, 'warning');
    } finally {
      isCheckingDuplicate = false;
      if (btn) {
        btn.classList.remove('loading');
        btn.innerHTML = `<span>KIỂM TRA TRÙNG ĐƠN (F4)</span>`;
      }
    }
  }

  /**
   * Display Red Warning Modal on POS
   */
  function showDuplicateWarningModal(customerName, duplicateOrders) {
    // Remove existing modal if any
    const existing = document.getElementById('ctv-dup-warning-modal');
    if (existing) existing.remove();

    const overlay = document.createElement('div');
    overlay.id = 'ctv-dup-warning-modal';
    overlay.className = 'ctv-modal-overlay';

    let ordersHtml = '';
    duplicateOrders.forEach((ord, i) => {
      const itemsHtml = ord.items.map(it => 
        `<div class="ctv-dup-item-entry">⚠️ ${it.name} (SKU: <b>${it.sku}</b>) x ${it.qty}</div>`
      ).join('');

      ordersHtml += `
        <div class="ctv-dup-info-card">
          <div class="ctv-info-row">
            <span class="ctv-info-label">Mã đơn đã làm:</span>
            <span class="ctv-info-value" style="color:#dc2626; font-size:14px;">#${ord.refNo}</span>
          </div>
          <div class="ctv-info-row">
            <span class="ctv-info-label">CTV / Khách:</span>
            <span class="ctv-info-value">${ord.customer} ${ord.tel ? '(' + ord.tel + ')' : ''}</span>
          </div>
          <div class="ctv-info-row">
            <span class="ctv-info-label">Người đã làm:</span>
            <span class="ctv-info-value">${ord.staff}</span>
          </div>
          <div class="ctv-info-row">
            <span class="ctv-info-label">Thời gian tạo:</span>
            <span class="ctv-info-value">${ord.time}</span>
          </div>
          <div style="margin-top:8px;">
            <div style="font-size:12px; font-weight:700; color:#991b1b; margin-bottom:4px;">Sản phẩm trùng khớp:</div>
            <div class="ctv-dup-items-list">
              ${itemsHtml}
            </div>
          </div>
        </div>
      `;
    });

    overlay.innerHTML = `
      <div class="ctv-warning-dialog">
        <div class="ctv-dialog-header">
          <span class="icon-alert">🚨</span>
          <div>
            <h3>CẢNH BÁO: ĐƠN HÀNG ĐÃ ĐƯỢC THỰC HIỆN!</h3>
            <div style="font-size:12px; color:#b91c1c;">Kiểm tra kỹ trước khi đóng gói / thanh toán để tránh làm thừa đơn.</div>
          </div>
        </div>
        <div class="ctv-dialog-body">
          ${ordersHtml}
        </div>
        <div class="ctv-dialog-actions">
          <button id="ctv-btn-modal-close" class="ctv-btn-dismiss">ĐÃ HIỂU & ĐÓNG (Enter / Esc)</button>
        </div>
      </div>
    `;

    document.body.appendChild(overlay);

    const closeBtn = overlay.querySelector('#ctv-btn-modal-close');
    const closeModal = () => {
      overlay.remove();
      window.removeEventListener('keydown', handleKey);
    };

    const handleKey = (e) => {
      if (e.key === 'Escape' || e.key === 'Enter') {
        e.preventDefault();
        closeModal();
      }
    };

    closeBtn.addEventListener('click', closeModal);
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) closeModal();
    });
    window.addEventListener('keydown', handleKey);
    closeBtn.focus();
  }

  /**
   * Display Toast on POS screen
   */
  function showPosToast(message, type = 'success') {
    const existing = document.querySelector('.ctv-pos-toast');
    if (existing) existing.remove();

    const toast = document.createElement('div');
    toast.className = `ctv-pos-toast toast-${type}`;
    let icon = '✅';
    if (type === 'warning') icon = '⚠️';
    else if (type === 'info') icon = 'ℹ️';

    toast.innerHTML = `<span style="font-size: 16px; line-height: 1;">${icon}</span> <div style="font-size: 13.5px; font-weight: 700;">${message}</div>`;
    document.body.appendChild(toast);

    setTimeout(() => {
      toast.style.transition = 'opacity 0.3s ease, transform 0.3s ease';
      toast.style.opacity = '0';
      toast.style.transform = 'translateY(-10px)';
      setTimeout(() => toast.remove(), 300);
    }, 3800);
  }

  // ==========================================================================
  // INVOICE DETAIL VIEWER (Revenue & Expenditure / Thu Nợ Khách Hàng)
  // ==========================================================================

  const invoiceRefMap = {};

  // Listen for captured debit invoices from injected.js (MAIN world)
  window.addEventListener('message', (event) => {
    if (event.source !== window || !event.data) return;
    if (event.data.type === '__CTV_DEBIT_INVOICES__' && Array.isArray(event.data.invoices)) {
      event.data.invoices.forEach(inv => {
        if (inv.RefNo && inv.RefID) {
          invoiceRefMap[String(inv.RefNo).trim()] = inv.RefID;
        }
      });
      scanAndDecorateInvoiceTable();
    }
  });

  // Inject injected.js script tag dynamically as fail-safe
  try {
    if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.getURL) {
      const s = document.createElement('script');
      s.src = chrome.runtime.getURL('content/injected.js');
      s.onload = function () { this.remove(); };
      (document.head || document.documentElement).appendChild(s);
    }
  } catch (e) {}

  /**
   * Strictly verify if current route is /directory/revenue-expenditure
   */
  function isRevenueExpenditureRoute() {
    const url = window.location.href || '';
    const hash = window.location.hash || '';
    const path = window.location.pathname || '';
    return hash.includes('/directory/revenue-expenditure') || 
           path.includes('/directory/revenue-expenditure') || 
           url.includes('/directory/revenue-expenditure');
  }

  // Handle SPA route changes
  window.addEventListener('hashchange', () => {
    if (!isRevenueExpenditureRoute()) {
      const modal = document.getElementById('ctv-invoice-detail-overlay');
      if (modal && modal.getAttribute('data-pd-context') !== 'giao_sg_invoice_lookup') modal.remove();
    } else {
      scanAndDecorateInvoiceTable();
    }
  });

  window.addEventListener('popstate', () => {
    if (!isRevenueExpenditureRoute()) {
      const modal = document.getElementById('ctv-invoice-detail-overlay');
      if (modal && modal.getAttribute('data-pd-context') !== 'giao_sg_invoice_lookup') modal.remove();
    } else {
      scanAndDecorateInvoiceTable();
    }
  });

  /**
   * Scan table for "Số hóa đơn" column and attach click listeners
   */
  function scanAndDecorateInvoiceTable() {
    // Only execute on route /directory/revenue-expenditure
    if (!isRevenueExpenditureRoute()) return;

    const headerCandidates = Array.from(document.querySelectorAll('th, [class*="th"], [role="columnheader"]'));
    const invoiceHeaders = headerCandidates.filter(el => {
      const txt = (el.innerText || '').trim().toLowerCase();
      return txt === 'số hóa đơn' || txt.includes('số hóa đơn');
    });

    if (invoiceHeaders.length === 0) return;

    invoiceHeaders.forEach(th => {
      const table = th.closest('table, .q-table, [role="table"]') || (th.parentElement && th.parentElement.parentElement && th.parentElement.parentElement.parentElement);
      if (!table) return;

      const headerRow = th.closest('tr, .q-tr, [role="row"]') || th.parentElement;
      if (!headerRow) return;

      const thSiblings = Array.from(headerRow.children);
      const colIndex = thSiblings.indexOf(th);
      if (colIndex === -1) return;

      const bodyRows = table.querySelectorAll('tbody tr, .q-table__middle tr, [role="row"]');
      bodyRows.forEach(row => {
        if (row.closest('thead') || row.classList.contains('header') || row.classList.contains('q-table__top')) return;
        if (row === headerRow) return;

        const cells = Array.from(row.children);
        const cell = cells[colIndex];
        if (!cell || cell.querySelector('.ctv-invoice-clickable')) return;

        const rawRefNo = (cell.innerText || '').trim();
        const match = rawRefNo.match(/\b(\d{6,14})\b/);
        if (!match) return;

        const refNo = match[1];

        cell.innerHTML = `
          <span class="ctv-invoice-clickable" data-ref-no="${refNo}" title="Click để xem chi tiết hóa đơn #${refNo}">${refNo}</span>
        `;

        const clickEl = cell.querySelector('.ctv-invoice-clickable');
        if (clickEl) {
          clickEl.addEventListener('click', (e) => {
            e.stopPropagation();
            e.preventDefault();
            handleOpenInvoiceDetail(refNo);
          });
        }
      });
    });
  }

  /**
   * Resolve RefID for an invoice number
   */
  async function resolveRefIdByRefNo(refNo, creds) {
    if (invoiceRefMap[refNo]) return invoiceRefMap[refNo];

    try {
      const payload = {
        StorePagging: 2,
        page: 1,
        PaggingDatas: [
          { ObjectName: "fromDate", ObjectValue: "2020-01-01T00:00:00+07:00", ObjectType: 5 },
          { ObjectName: "toDate", ObjectValue: "2030-12-31T23:59:59+07:00", ObjectType: 5 },
          { ObjectName: "BranchID", ObjectValue: creds.branchId, ObjectType: 6 },
          { ObjectName: "TypeSort", ObjectValue: 1, ObjectType: 7 },
          { ObjectName: "cashierID", ObjectValue: "00000000-0000-0000-0000-000000000000", ObjectType: 6 },
          { ObjectName: "employeeID", ObjectValue: "00000000-0000-0000-0000-000000000000", ObjectType: 6 },
          { ObjectName: "isCheckByTaxAccountant", ObjectValue: "false", ObjectType: 3 },
          { ObjectName: "listTagID", ObjectValue: "", ObjectType: 1 }
        ],
        Limit: 10,
        Filter: JSON.stringify([["RefNo", "=", refNo]]),
        Sort: JSON.stringify([{ property: "RefDate", direction: "DESC" }])
      };

      const res = await fetch(`${window.location.origin}/salecloud/${creds.backend}/api/v1/SaInvoice/pagging`, {
        method: "POST",
        credentials: "include",
        headers: {
          "accept": "application/json, text/plain, */*",
          "authorization": `Bearer ${creds.token}`,
          "companycode": creds.companyCode,
          "content-type": "application/json",
          "x-misa-branchid": creds.branchId,
          "x-misa-userid": creds.userId,
          "x-misa-username": creds.userName
        },
        body: JSON.stringify(payload)
      });

      if (!res.ok) return null;
      const json = await res.json();
      if (json.Success && Array.isArray(json.Data) && json.Data.length > 0) {
        const found = json.Data.find(item => item.RefNo === refNo) || json.Data[0];
        if (found && found.RefID) {
          invoiceRefMap[refNo] = found.RefID;
          return found.RefID;
        }
      }
    } catch (e) {
      console.warn('[CTV Extension] resolveRefId error:', e);
    }
    return null;
  }

  /**
   * Fetch full invoice detail from SAInvoice/getdetail API
   */
  async function fetchFullInvoiceDetail(refId, creds) {
    const url = `${window.location.origin}/salecloud/${creds.backend}/api/v1/SAInvoice/getdetail?refId=${encodeURIComponent(refId)}`;
    const res = await fetch(url, {
      method: 'GET',
      credentials: 'include',
      headers: {
        'accept': 'application/json, text/plain, */*',
        'authorization': `Bearer ${creds.token}`,
        'companycode': creds.companyCode,
        'x-misa-branchid': creds.branchId,
        'x-misa-userid': creds.userId,
        'x-misa-username': creds.userName
      }
    });

    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }

    const json = await res.json();
    if (json.Success && json.Data) {
      return json.Data;
    }
    return null;
  }

  /**
   * Handle click on invoice number
   */
  async function handleOpenInvoiceDetail(refNo) {
    if (!refNo || !isRevenueExpenditureRoute()) return;
    showPosToast(`Đang tải hóa đơn #${refNo}...`, 'info');

    try {
      const creds = getAuthCredentials();
      if (!creds.token) {
        showPosToast('Không tìm thấy token đăng nhập. Vui lòng thử lại!', 'warning');
        return;
      }

      let refId = invoiceRefMap[refNo];
      if (!refId) {
        refId = await resolveRefIdByRefNo(refNo, creds);
      }

      if (!refId) {
        showPosToast(`Không tìm thấy mã RefID của hóa đơn #${refNo}`, 'warning');
        return;
      }

      const invoiceData = await fetchFullInvoiceDetail(refId, creds);
      if (!invoiceData) {
        showPosToast(`Không thể tải chi tiết hóa đơn #${refNo}`, 'warning');
        return;
      }

      showInvoiceDetailModal(invoiceData);
    } catch (err) {
      console.error('[CTV Extension] Lỗi xem hóa đơn:', err);
      showPosToast(`Lỗi: ${err.message}`, 'warning');
    }
  }

  /**
   * Render Invoice Detail Modal
   */
  function showInvoiceDetailModal(data, options) {
    const context = options && options.context ? String(options.context) : '';
    const allowOutsideRevenueRoute = context === 'giao_sg_invoice_lookup';
    if (!data || (!allowOutsideRevenueRoute && !isRevenueExpenditureRoute())) return;

    const existing = document.getElementById('ctv-invoice-detail-overlay');
    if (existing) existing.remove();

    const footer = Array.isArray(data.FooterSAInvoiceDetail)
      ? (data.FooterSAInvoiceDetail[0] || {})
      : (data.FooterSAInvoiceDetail && typeof data.FooterSAInvoiceDetail === 'object' ? data.FooterSAInvoiceDetail : data);
    const details = Array.isArray(data.SAInvoiceDetails) ? data.SAInvoiceDetails : [];
    const payments = Array.isArray(data.SAInvoicePayment)
      ? data.SAInvoicePayment
      : (Array.isArray(data.SAInvoicePayments) ? data.SAInvoicePayments : []);

    const refNo = footer.RefNo || '';
    const formatRefDate = footer.FormatRefDate || (footer.RefDate ? new Date(footer.RefDate).toLocaleString('vi-VN') : '');
    const employeeName = footer.EmployeeName || footer.SaleStaff || '—';
    const cashier = footer.Cashier || '—';
    const customerName = footer.CustomerName || '—';
    const customerTel = footer.Tel ? `(${footer.Tel})` : '';

    const isDebt = (footer.DebitAmount > 0) || (payments.length > 0 && payments[0].PaymentType === 3);
    const paymentName = (payments[0] && payments[0].PaymentName) || (isDebt ? 'Ghi nợ' : 'Đã thu');
    const chipClass = isDebt ? 'ctv-badge-chip-orange' : 'ctv-badge-chip-green';

    const totalItemAmount = formatVND(footer.TotalItemAmount || footer.TotalAmount || 0);
    const totalPaymentAmount = formatVND(footer.BillPayAmount || footer.TotalAmount || 0);
    const debitAmount = formatVND(footer.DebitAmount || 0);

    const itemsHtml = details.map(item => {
      const name = item.InventoryItemName || item.SKUCode || '';
      const sku = item.SKUCode || '';
      const unit = item.UnitName || 'Chiếc';
      const qty = item.Quantity || 1;
      const unitPrice = formatVND(item.UnitPrice || 0);
      const amount = formatVND(item.Amount || 0);

      return `
        <tr>
          <td>
            <div style="font-weight: 700; color: #1e293b; max-width: 320px; word-break: break-word;">${escapeHtml(name)}</div>
            <div style="font-size: 11.5px; color: #64748b;">${escapeHtml(sku)}</div>
          </td>
          <td style="text-align: left;">${escapeHtml(unit)}</td>
          <td style="text-align: right; font-weight: 600;">${qty}</td>
          <td style="text-align: right;">${unitPrice}</td>
          <td style="text-align: right; font-weight: 700; color: #0f172a;">${amount}</td>
        </tr>
      `;
    }).join('');

    const overlay = document.createElement('div');
    overlay.id = 'ctv-invoice-detail-overlay';
    overlay.className = 'ctv-invoice-modal-overlay';
    overlay.setAttribute('data-pd-context', context || 'revenue_expenditure');
    if (allowOutsideRevenueRoute) {
      overlay.style.zIndex = '2147483647';
    }

    overlay.innerHTML = `
      <div class="ctv-invoice-card" role="dialog" aria-modal="true">
        <div class="ctv-invoice-header">
          <div></div>
          <button id="ctv-btn-invoice-x" type="button" class="ctv-invoice-close-x" title="Đóng (Esc)">✕</button>
        </div>

        <div class="ctv-invoice-body">
          <div class="ctv-invoice-title">Hóa đơn thanh toán</div>
          <div class="ctv-invoice-subtitle">Số: <b>${escapeHtml(refNo)}</b></div>

          <div class="ctv-invoice-info-box">
            <div class="ctv-invoice-info-row">
              <span class="ctv-invoice-label">Ngày:</span>
              <span class="ctv-invoice-value">${escapeHtml(formatRefDate)} <span class="ctv-badge-chip ${chipClass}">${escapeHtml(paymentName)}</span></span>
            </div>
            <div class="ctv-invoice-info-row">
              <span class="ctv-invoice-label">Nhân viên:</span>
              <span class="ctv-invoice-value">${escapeHtml(employeeName)}</span>
            </div>
            <div class="ctv-invoice-info-row">
              <span class="ctv-invoice-label">Thu ngân:</span>
              <span class="ctv-invoice-value">${escapeHtml(cashier)}</span>
            </div>
            <div class="ctv-invoice-info-row">
              <span class="ctv-invoice-label">Khách hàng:</span>
              <span class="ctv-invoice-value">${escapeHtml(customerName)} <span style="font-weight: 400; color: #64748b;">${escapeHtml(customerTel)}</span></span>
            </div>
          </div>

          <div class="ctv-invoice-table-wrap">
            <div class="ctv-invoice-table-scroll">
              <table class="ctv-invoice-table">
                <thead>
                  <tr>
                    <th style="width: 40%;">Tên hàng hóa</th>
                    <th style="width: 15%;">Đơn vị tính</th>
                    <th style="width: 10%; text-align: right;">Số lượng</th>
                    <th style="width: 15%; text-align: right;">Đơn giá</th>
                    <th style="width: 20%; text-align: right;">Thành tiền</th>
                  </tr>
                </thead>
                <tbody>
                  ${itemsHtml || '<tr><td colspan="5" style="text-align: center; color: #94a3b8; padding: 16px;">Không có chi tiết hàng hóa</td></tr>'}
                </tbody>
              </table>
            </div>
          </div>

          <div class="ctv-invoice-summary-box">
            <div class="ctv-summary-col">
              <div class="ctv-summary-row">
                <span style="color: #64748b; font-weight: 600;">Thành tiền:</span>
                <span style="font-weight: 700; color: #1e293b;">${totalItemAmount}</span>
              </div>
            </div>
            <div class="ctv-summary-col">
              <div class="ctv-summary-row">
                <span style="color: #64748b; font-weight: 600;">Tổng thanh toán:</span>
                <span style="font-weight: 700; color: #1e293b;">${totalPaymentAmount}</span>
              </div>
              <div class="ctv-summary-row" style="margin-top: 6px;">
                <span style="color: #b91c1c; font-weight: 600;">Công nợ:</span>
                <span style="font-weight: 700; color: #b91c1c;">${debitAmount}</span>
              </div>
            </div>
          </div>
        </div>

        <div class="ctv-invoice-footer-actions">
          <button id="ctv-btn-invoice-print" type="button" class="ctv-btn-print">In hóa đơn</button>
          <button id="ctv-btn-invoice-close" type="button" class="ctv-btn-primary-close">Đóng (Esc)</button>
        </div>
      </div>
    `;

    document.body.appendChild(overlay);

    const closeModal = () => {
      overlay.remove();
      window.removeEventListener('keydown', handleKey, true);
    };

    const handleKey = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        if (typeof e.stopPropagation === 'function') e.stopPropagation();
        if (typeof e.stopImmediatePropagation === 'function') e.stopImmediatePropagation();
        closeModal();
      }
    };

    overlay.querySelector('#ctv-btn-invoice-x').addEventListener('click', closeModal);
    overlay.querySelector('#ctv-btn-invoice-close').addEventListener('click', closeModal);
    overlay.querySelector('#ctv-btn-invoice-print').addEventListener('click', () => {
      window.print();
    });

    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) closeModal();
    });

    window.addEventListener('keydown', handleKey, true);
    const xBtn = overlay.querySelector('#ctv-btn-invoice-x');
    if (xBtn && typeof xBtn.focus === 'function') xBtn.focus();
  }

  function updateFloatingBadgeCount(count) {
    const infoEl = document.getElementById('ctv-cache-count-text');
    if (infoEl) {
      infoEl.innerText = `${count} dòng đơn 12h`;
    }
  }

  /**
   * Locate the POS payment button row inside the right sidebar (never the root page container).
   */
  function findPosPayButtonRow() {
    const allBtns = Array.from(document.querySelectorAll('button, [role="button"], div, span, a'));
    const payBtn =
      allBtns.find((el) => {
        if (el.tagName !== 'BUTTON') return false;
        const txt = (el.innerText || '').trim();
        return txt === 'Thu tiền (F9)' || txt.startsWith('Thu tiền');
      }) ||
      allBtns.find((el) => {
        const txt = (el.innerText || '').trim();
        return txt === 'Thu tiền (F9)' || txt.startsWith('Thu tiền');
      });

    if (!payBtn) return null;

    let rowWithSaveTemp = null;
    let cur = payBtn;
    while (cur && cur.parentElement && cur.parentElement !== document.body && cur.parentElement.id !== 'app') {
      const parent = cur.parentElement;
      const pWidth = parent.clientWidth || 0;
      if (pWidth > 650) break;
      const pTxt = parent.innerText || '';
      if (pTxt.includes('Lưu tạm') && pTxt.includes('Thu tiền')) {
        rowWithSaveTemp = parent;
        break;
      }
      cur = parent;
    }

    if (rowWithSaveTemp && rowWithSaveTemp.parentElement && rowWithSaveTemp.parentElement !== document.body) {
      return rowWithSaveTemp;
    }

    // Fallback for "Sửa đơn" mode (no "Lưu tạm" button in sidebar): use the direct small row containing payBtn
    const directParent = payBtn.parentElement;
    if (
      directParent &&
      directParent !== document.body &&
      directParent.parentElement &&
      directParent.parentElement !== document.body &&
      (directParent.clientWidth || 0) <= 650 &&
      (directParent.clientHeight || 0) <= 120
    ) {
      return directParent;
    }
    return payBtn.parentElement && payBtn.parentElement !== document.body ? payBtn : null;
  }

  // One compact row for extension actions above the native payment buttons.
  function ensurePosActionRow(btnRow) {
    let row = document.getElementById('ctv-pos-actions-row');
    if (!row) {
      row = document.createElement('div');
      row.id = 'ctv-pos-actions-row';
      row.className = 'ctv-pos-actions-row';
    }
    if (row.parentElement !== btnRow.parentElement || row.nextElementSibling !== btnRow) {
      btnRow.parentElement.insertBefore(row, btnRow);
    }
    return row;
  }

  /** Inject duplicate check in the shared extension action row. */
  function injectCheckButtonOnPOS() {
    try {
      const btnRow = findPosPayButtonRow();
      if (!btnRow || !btnRow.parentElement) return;
      const actionRow = ensurePosActionRow(btnRow);

      const existingWrapper = document.getElementById('ctv-above-pay-wrapper');
      if (existingWrapper) {
        if (existingWrapper.parentElement !== actionRow) {
          actionRow.insertBefore(existingWrapper, actionRow.firstChild);
        }
        return;
      }

      const wrapper = document.createElement('div');
      wrapper.id = 'ctv-above-pay-wrapper';
      wrapper.className = 'ctv-duplicate-action';

      const btn = document.createElement('button');
      btn.id = 'ctv-btn-above-pay';
      btn.type = 'button';
      btn.className = 'ctv-check-dup-btn ctv-btn-large';
      btn.title = 'Kiểm tra xem đơn hàng và các sản phẩm của CTV này đã được làm trong 12h qua chưa (Phím tắt F4)';
      btn.innerHTML = `<span>KIỂM TRA TRÙNG ĐƠN (F4)</span>`;
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        checkDuplicateOrderOnPOS();
      });

      wrapper.appendChild(btn);
      actionRow.insertBefore(wrapper, actionRow.firstChild);
    } catch (err) {
      console.warn('[CTV Extension] Button inject error:', err);
    }
  }

  // ==========================================================================
  // EXPORT CTV DEBT REPORT (9-DOTS MENU & KANBAN MODAL & EXCELJS FORMATTER)
  // ==========================================================================

  let debtCustomersCache = [];
  let debtClassifications = { last_week_only: [], all_data: [] };
  let isExportingBulk = false;

  /**
   * Helper: Calculate week folder name (e.g. "9-15" or "29.11-1.12" when spanning 2 months)
   */
  function getWeekFolderName(fromDate, toDate) {
    const fromD = fromDate.getDate();
    const fromM = fromDate.getMonth() + 1;
    const toD = toDate.getDate();
    const toM = toDate.getMonth() + 1;
    if (fromM === toM) {
      return `${fromD}-${toD}`;
    } else {
      return `${fromD}.${fromM}-${toD}.${toM}`;
    }
  }

  /**
   * Helper: Calculate last week date range (Monday to Sunday)
   */
  function getLastWeekDateRange() {
    const now = new Date();
    const dayOfWeek = now.getDay();
    const daysSinceMonday = dayOfWeek === 0 ? 6 : dayOfWeek - 1;
    const thisMonday = new Date(now);
    thisMonday.setDate(now.getDate() - daysSinceMonday);
    const lastMonday = new Date(thisMonday);
    lastMonday.setDate(thisMonday.getDate() - 7);
    const lastSunday = new Date(lastMonday);
    lastSunday.setDate(lastMonday.getDate() + 6);

    const pad = (n) => String(n).padStart(2, '0');
    const fromStr = `${lastMonday.getFullYear()}-${pad(lastMonday.getMonth() + 1)}-${pad(lastMonday.getDate())}`;
    const toStr = `${lastSunday.getFullYear()}-${pad(lastSunday.getMonth() + 1)}-${pad(lastSunday.getDate())}`;

    const fromDateApi = new Date(fromStr + "T00:00:00+07:00").toISOString();
    const toDateApi = new Date(toStr + "T23:59:59.999+07:00").toISOString();

    const fmt = (d) => `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
    const label = `${fmt(lastMonday)} → ${fmt(lastSunday)}`;
    const folderName = getWeekFolderName(lastMonday, lastSunday);

    return { fromDateApi, toDateApi, fromStr, toStr, lastMonday, lastSunday, label, folderName };
  }

  /**
   * Helper: Parse ISO Date string to MShopKeeper Export UTC offset format
   */
  function parseDateForExport(dateStr, isEndOfDay = false) {
    if (!dateStr) return '';
    try {
      const dtStr = String(dateStr).replace('Z', '+00:00');
      let datePart = dtStr.includes('T') ? dtStr.split('T')[0] : dtStr.slice(0, 10);
      if (isEndOfDay) {
        return `${datePart}T16:59:59.999Z`;
      } else {
        const parts = datePart.split('-');
        const d = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));
        d.setDate(d.getDate() - 1);
        const pad = (n) => String(n).padStart(2, '0');
        const prevDate = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
        return `${prevDate}T17:00:00.000Z`;
      }
    } catch (e) {
      return dateStr;
    }
  }

  /**
   * Load classifications from chrome.storage.local
   */
  async function loadDebtClassifications() {
    return new Promise((resolve) => {
      try {
        if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
          chrome.storage.local.get(['ctv_debt_classifications'], (res) => {
            const data = res.ctv_debt_classifications || {};
            debtClassifications = {
              last_week_only: Array.isArray(data.last_week_only) ? data.last_week_only : [],
              all_data: Array.isArray(data.all_data) ? data.all_data : []
            };
            resolve(debtClassifications);
          });
        } else {
          resolve(debtClassifications);
        }
      } catch (e) {
        resolve(debtClassifications);
      }
    });
  }

  /**
   * Save classifications to chrome.storage.local
   */
  async function saveDebtClassifications(data) {
    debtClassifications = {
      last_week_only: Array.from(new Set(data.last_week_only || [])),
      all_data: Array.from(new Set(data.all_data || []))
    };
    return new Promise((resolve) => {
      try {
        if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
          chrome.storage.local.set({ ctv_debt_classifications: debtClassifications }, () => {
            resolve(true);
          });
        } else {
          resolve(true);
        }
      } catch (e) {
        resolve(false);
      }
    });
  }

  /**
   * Fetch debt customer list from MShopKeeper API (CustomerReceipt/debit-paging)
   */
  async function fetchDebtCustomersFromAPI() {
    const creds = getAuthCredentials();
    if (!creds.token) {
      throw new Error('Chưa tìm thấy Token xác thực. Vui lòng tải lại trang MShopKeeper!');
    }

    const payload = {
      StorePagging: 2,
      page: 1,
      PaggingDatas: [
        { ObjectName: "BranchID", ObjectValue: creds.branchId, ObjectType: 6 },
        { ObjectName: "ListRefID", ObjectValue: "", ObjectType: 1 },
        { ObjectName: "fromDate", ObjectValue: "2000-01-01T00:00:00+07:00", ObjectType: 5 },
        { ObjectName: "toDate", ObjectValue: "2099-12-31T23:59:59+07:00", ObjectType: 5 },
        { ObjectName: "userID", ObjectValue: creds.userId, ObjectType: 6 }
      ],
      Limit: 500,
      Filter: "",
      Sort: ""
    };

    const url = `${window.location.origin}/salecloud/${creds.backend}/api/v1/CustomerReceipt/debit-paging`;
    const res = await fetch(url, {
      method: "POST",
      credentials: "include",
      headers: {
        "accept": "application/json, text/plain, */*",
        "authorization": `Bearer ${creds.token}`,
        "companycode": creds.companyCode,
        "content-type": "application/json",
        "x-misa-branchid": creds.branchId,
        "x-misa-userid": creds.userId,
        "x-misa-username": creds.userName
      },
      body: JSON.stringify(payload)
    });

    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }

    const json = await res.json();
    if (json.Success && Array.isArray(json.Data)) {
      debtCustomersCache = json.Data.filter(c => {
        const debt = c.CustomerDebitAmount != null ? c.CustomerDebitAmount : (c.TotalDebitAmount != null ? c.TotalDebitAmount : 0);
        return debt > 0;
      });
      return debtCustomersCache;
    }
    return [];
  }

  /**
   * Fetch active debit date range for a customer (for All-Data export)
   */
  async function fetchCustomerDebitDates(cid, creds) {
    try {
      const url = `${window.location.origin}/salecloud/${creds.backend}/api/v1/CustomerReceipt/getdebit?customerID=${encodeURIComponent(cid)}&branchID=${encodeURIComponent(creds.branchId)}`;
      const res = await fetch(url, {
        method: "GET",
        credentials: "include",
        headers: {
          "accept": "application/json, text/plain, */*",
          "authorization": `Bearer ${creds.token}`,
          "companycode": creds.companyCode,
          "x-misa-branchid": creds.branchId,
          "x-misa-userid": creds.userId,
          "x-misa-username": creds.userName
        }
      });

      if (!res.ok) return null;
      const json = await res.json();

      let records = [];
      if (json.Success && Array.isArray(json.Data)) {
        records = json.Data;
      } else if (Array.isArray(json)) {
        records = json;
      }

      if (records.length > 0) {
        const validDates = records
          .map(r => r.RefDate)
          .filter(d => Boolean(d))
          .sort();

        if (validDates.length > 0) {
          const firstDate = validDates[0];
          const lastDate = validDates[validDates.length - 1];
          return {
            fromDateApi: parseDateForExport(firstDate, false),
            toDateApi: parseDateForExport(lastDate, true),
            firstDate,
            lastDate,
            count: records.length
          };
        }
      }
    } catch (e) {
      console.warn('[CTV Extension] fetchCustomerDebitDates error:', e);
    }

    // Fallback if no specific transactions found
    return {
      fromDateApi: "2020-01-01T17:00:00.000Z",
      toDateApi: "2030-12-31T16:59:59.999Z",
      firstDate: "2020-01-01",
      lastDate: "2030-12-31",
      count: 0
    };
  }

  /**
   * Format Excel buffer with ExcelJS (Matching toolMisaGetFile Python openpyxl format 100%)
   */
  async function formatExcelBuffer(rawBuffer) {
    const ExcelJS = (typeof window !== 'undefined' && window.ExcelJS) ? window.ExcelJS : null;
    if (!ExcelJS) {
      console.warn('[CTV Extension] ExcelJS library not found, returning raw buffer.');
      return rawBuffer;
    }

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(rawBuffer);
    const ws = wb.worksheets[0];
    if (!ws) return rawBuffer;

    const dataStart = 10;
    const rawRows = [];
    let dataSectionEnded = false;

    // Step 1: Read valid rows and strip subtotals
    for (let r = dataStart; r <= ws.rowCount; r++) {
      const row = ws.getRow(r);
      const aVal = row.getCell(1).value;
      const bVal = row.getCell(2).value;
      const cVal = row.getCell(3).value;
      const dVal = row.getCell(4).value;

      const aStr = aVal ? String(aVal).trim().toLowerCase() : '';
      const cStr = cVal ? String(cVal).trim() : '';

      if (['công nợ', 'cong no', 'giảm', 'giam', 'phát sinh', 'phat sinh', 'còn lại', 'con lai'].some(k => aStr.includes(k))) {
        dataSectionEnded = true;
        continue;
      }
      if (!aVal && !bVal && !cVal && !dVal) continue;
      if (['cộng', 'cong', 'tổng', 'tong'].includes(aStr)) continue;
      if (dataSectionEnded) continue;

      const hasDate = Boolean(aVal) && (aStr.includes('-') || aStr.includes('/')) && aStr.length >= 8;
      const hasProduct = Boolean(cVal) && cStr.length > 2;

      if (hasDate || hasProduct) {
        rawRows.push({ a: aVal, b: bVal, c: cVal, d: dVal });
      }
    }

    if (rawRows.length === 0) {
      return rawBuffer;
    }

    // Step 2: Unmerge all cells in data section
    const merges = Object.keys(ws._merges || {});
    for (const m of merges) {
      const range = ws._merges[m];
      if (range && range.top >= dataStart) {
        try {
          ws.unMergeCells(range.top, range.left, range.bottom, range.right);
        } catch (e) {}
      }
    }

    // Step 3: Clear old data section completely (reset row style & cell fill to prevent inheriting subtotal color)
    const origMax = ws.rowCount;
    for (let r = dataStart; r <= origMax; r++) {
      const row = ws.getRow(r);
      row.style = {};
      row.fill = undefined;
      for (let c = 1; c <= 4; c++) {
        const cell = row.getCell(c);
        cell.value = null;
        cell.style = {};
        cell.border = undefined;
        cell.fill = undefined;
      }
    }

    // Styles
    const fontRegular = { name: 'Times New Roman', size: 12 };
    const fontBold = { name: 'Times New Roman', size: 12, bold: true };
    const alignCenter = { horizontal: 'center', vertical: 'middle' };
    const alignLeft = { horizontal: 'left', vertical: 'middle' };
    const alignRight = { horizontal: 'right', vertical: 'middle' };
    const fillTotal = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FFFDE9D9' }
    };
    const thinBorder = {
      top: { style: 'thin' },
      left: { style: 'thin' },
      bottom: { style: 'thin' },
      right: { style: 'thin' }
    };

    const docGroups = {};
    let currentDoc = null;
    let docStartRow = null;

    // Step 4: Write clean data
    for (let i = 0; i < rawRows.length; i++) {
      const writeRow = dataStart + i;
      const row = ws.getRow(writeRow);
      row.style = {};
      row.fill = undefined;
      const { a, b, c, d } = rawRows[i];

      // Col A: Date dd/MM/yyyy
      let dateStr = '';
      if (a) {
        if (a instanceof Date) {
          const dd = String(a.getDate()).padStart(2, '0');
          const mm = String(a.getMonth() + 1).padStart(2, '0');
          dateStr = `${dd}/${mm}/${a.getFullYear()}`;
        } else {
          const aS = String(a).trim();
          const datePart = aS.includes('T') ? aS.split('T')[0] : (aS.includes(' ') ? aS.split(' ')[0] : aS);
          if (datePart.includes('-') && datePart.length >= 10) {
            const parts = datePart.split('-');
            dateStr = `${String(parts[2]).padStart(2, '0')}/${String(parts[1]).padStart(2, '0')}/${parts[0]}`;
          } else {
            dateStr = datePart;
          }
        }
      }
      const cA = row.getCell(1);
      cA.value = dateStr;
      cA.font = fontRegular;
      cA.alignment = alignCenter;

      // Col B: Doc No
      const bStr = b ? String(b).trim() : '';
      const cB = row.getCell(2);
      cB.value = bStr || null;
      cB.font = fontRegular;
      cB.alignment = alignCenter;

      if (bStr) {
        if (currentDoc && docStartRow) {
          docGroups[docStartRow] = { docNo: currentDoc, endRow: writeRow - 1 };
        }
        currentDoc = bStr;
        docStartRow = writeRow;
      }

      // Col C: Product name
      const cC = row.getCell(3);
      cC.value = c ? String(c).trim() : null;
      cC.font = fontRegular;
      cC.alignment = alignLeft;

      // Col D: Amount
      let amount = 0;
      if (d !== null && d !== undefined) {
        amount = Math.round(Number(d)) || 0;
      }
      const cD = row.getCell(4);
      cD.value = amount;
      cD.font = fontRegular;
      cD.alignment = alignRight;
      cD.numFmt = '#,##0';
    }

    const lastDataRow = dataStart + rawRows.length - 1;
    if (currentDoc && docStartRow) {
      docGroups[docStartRow] = { docNo: currentDoc, endRow: lastDataRow };
    }

    // Step 5: Merge Col B for same doc
    for (const [startR, info] of Object.entries(docGroups)) {
      const sR = parseInt(startR, 10);
      const eR = info.endRow;
      if (eR > sR) {
        try {
          ws.mergeCells(sR, 2, eR, 2);
          ws.getCell(sR, 2).alignment = alignCenter;
        } catch (e) {}
      }
    }

    // Step 6: Total row
    const totalRow = lastDataRow + 1;
    const totalAmount = rawRows.reduce((sum, item) => sum + (Math.round(Number(item.d)) || 0), 0);

    const tRow = ws.getRow(totalRow);
    tRow.style = {};
    tRow.fill = undefined;

    const tA = tRow.getCell(1);
    tA.value = 'Tổng cộng';
    tA.font = fontBold;
    tA.alignment = alignCenter;

    const tD = tRow.getCell(4);
    tD.value = totalAmount;
    tD.font = fontBold;
    tD.alignment = alignRight;
    tD.numFmt = '#,##0';

    for (let c = 1; c <= 4; c++) {
      tRow.getCell(c).fill = fillTotal;
    }

    // Step 7: Column widths
    ws.getColumn(1).width = 14;
    ws.getColumn(2).width = 18;
    ws.getColumn(3).width = 40;
    ws.getColumn(4).width = 18;

    // Step 8: Borders (Header rows 8-9 and data rows)
    for (let r = 8; r <= 9; r++) {
      for (let c = 1; c <= 4; c++) {
        ws.getCell(r, c).border = thinBorder;
      }
    }
    for (let r = dataStart; r <= totalRow; r++) {
      for (let c = 1; c <= 4; c++) {
        ws.getCell(r, c).border = thinBorder;
      }
    }

    const outBuf = await wb.xlsx.writeBuffer();
    return outBuf;
  }

  /**
   * Download Blob as file
   */
  function downloadBlobAsFile(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      a.remove();
      URL.revokeObjectURL(url);
    }, 1000);
  }

  /**
   * Convert ArrayBuffer to Base64 string
   */
  function bufferToBase64(buffer) {
    let binary = '';
    const bytes = new Uint8Array(buffer);
    const len = bytes.byteLength;
    for (let i = 0; i < len; i++) {
      binary += String.fromCharCode(bytes[i]);
    }
    return btoa(binary);
  }

  /**
   * Download file directly into a subfolder in user's Downloads without ZIP
   */
  async function downloadFileToFolder(buffer, folderName, filename) {
    const base64 = bufferToBase64(buffer);
    const dataUrl = `data:application/vnd.openxmlformats-officedocument.spreadsheetml.sheet;base64,${base64}`;
    const targetPath = folderName ? `${folderName}/${filename}` : filename;

    return new Promise((resolve) => {
      if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.sendMessage) {
        chrome.runtime.sendMessage({
          action: 'DOWNLOAD_TO_FOLDER',
          url: dataUrl,
          filename: targetPath
        }, (res) => {
          if (chrome.runtime.lastError || !res || !res.success) {
            // Fallback to standard download if background API fails
            downloadBufferAsFile(buffer, filename);
            resolve({ success: false });
          } else {
            resolve({ success: true, downloadId: res.downloadId });
          }
        });
      } else {
        downloadBufferAsFile(buffer, filename);
        resolve({ success: false });
      }
    });
  }

  /**
   * Download ArrayBuffer as file
   */
  function downloadBufferAsFile(buffer, filename) {
    const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    downloadBlobAsFile(blob, filename);
  }

  /**
   * Call ReportList/exportdata API to get raw Excel file
   */
  async function callExportDataAPI(creds, cid, fromDateApi, toDateApi) {
    const objParams = JSON.stringify({
      FromDate: fromDateApi,
      ToDate: toDateApi,
      BranchName: "Chuỗi cửa hàng",
      Period: 35,
      ReportID: "RP_CustomerDebtDetailByInventory",
      BranchID: creds.branchId,
      CustomerCategoryID: "00000000-0000-0000-0000-000000000000",
      CustomerID: cid,
      isShopChain: creds.branchId
    });

    const payload = {
      LayoutCode: "RP_CustomerDebtDetailByInventory",
      ReportID: "RP_CustomerDebtDetailByInventory",
      BranchID: creds.branchId,
      Sort: "",
      Filter: "",
      ObjParams: objParams,
      PageSize: null,
      IsExportDataType: true
    };

    let url = `${window.location.origin}/${creds.backend}/api/ReportList/exportdata`;
    let res = await fetch(url, {
      method: "POST",
      credentials: "include",
      headers: {
        "accept": "application/json, text/plain, */*",
        "authorization": `Bearer ${creds.token}`,
        "companycode": creds.companyCode,
        "content-type": "application/json",
        "x-misa-branchid": creds.branchId,
        "x-misa-userid": creds.userId,
        "x-misa-username": creds.userName
      },
      body: JSON.stringify(payload)
    });

    if (res.status === 404) {
      // Fallback to backendg1 if backend was different
      const fallbackUrl = `${window.location.origin}/backendg1/api/ReportList/exportdata`;
      res = await fetch(fallbackUrl, {
        method: "POST",
        credentials: "include",
        headers: {
          "accept": "application/json, text/plain, */*",
          "authorization": `Bearer ${creds.token}`,
          "companycode": creds.companyCode,
          "content-type": "application/json",
          "x-misa-branchid": creds.branchId,
          "x-misa-userid": creds.userId,
          "x-misa-username": creds.userName
        },
        body: JSON.stringify(payload)
      });
    }

    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }

    const contentType = res.headers.get("content-type") || "";
    if (contentType.includes("spreadsheet") || contentType.includes("excel") || contentType.includes("octet-stream")) {
      return await res.arrayBuffer();
    }

    const json = await res.json();
    if (json.Success && json.Data && json.Data.Base64Data) {
      const binaryStr = atob(json.Data.Base64Data);
      const len = binaryStr.length;
      const bytes = new Uint8Array(len);
      for (let i = 0; i < len; i++) {
        bytes[i] = binaryStr.charCodeAt(i);
      }
      return bytes.buffer;
    }

    throw new Error(json.ErrorMessage || json.message || "Không thể trích xuất file Excel từ phản hồi của MShopKeeper");
  }

  /**
   * Generate formatted customer Excel buffer without auto-downloading
   */
  async function generateCustomerExcelBuffer(customer, columnType) {
    const creds = getAuthCredentials();
    const cid = customer.CustomerID;
    const name = customer.CustomerName || `KH_${cid.slice(0, 8)}`;
    const safeName = name.replace(/[\\/*?:"<>|]/g, '_').trim();
    const filename = `${safeName}.xlsx`;

    let fromDateApi = '';
    let toDateApi = '';

    if (columnType === 'last_week_only') {
      const lastWeek = getLastWeekDateRange();
      fromDateApi = lastWeek.fromDateApi;
      toDateApi = lastWeek.toDateApi;
    } else {
      const dateRange = await fetchCustomerDebitDates(cid, creds);
      fromDateApi = dateRange.fromDateApi;
      toDateApi = dateRange.toDateApi;
    }

    const rawBuffer = await callExportDataAPI(creds, cid, fromDateApi, toDateApi);
    const formattedBuffer = await formatExcelBuffer(rawBuffer);
    return { filename, buffer: formattedBuffer, safeName };
  }

  /**
   * Export single customer Excel and trigger download
   */
  async function exportCustomerFile(customer, columnType) {
    const fileData = await generateCustomerExcelBuffer(customer, columnType);
    downloadBufferAsFile(fileData.buffer, fileData.filename);
    return fileData.filename;
  }

  /**
   * Open CTV Debt Export Modal
   */
  async function openDebtExportModal() {
    let overlay = document.getElementById('ctv-debt-export-overlay');
    if (overlay) overlay.remove();

    overlay = document.createElement('div');
    overlay.id = 'ctv-debt-export-overlay';
    overlay.className = 'ctv-debt-overlay';

    const lastWeekInfo = getLastWeekDateRange();

    overlay.innerHTML = `
      <div class="ctv-debt-dialog" role="dialog" aria-modal="true">
        <div class="ctv-debt-header">
          <div class="ctv-debt-title-group">
            <span class="ctv-debt-title-icon">📊</span>
            <div>
              <h2 class="ctv-debt-title">Xuất Báo Cáo Công Nợ CTV</h2>
              <div class="ctv-debt-subtitle">Tự động định dạng Excel chuẩn MShopKeeper | Tuần trước: <b>${lastWeekInfo.label}</b></div>
            </div>
          </div>
          <button id="ctv-debt-close-x" type="button" class="ctv-debt-close-btn" title="Đóng (Esc)">✕</button>
        </div>

        <div class="ctv-debt-toolbar">
          <div class="ctv-debt-search-box">
            <span class="ctv-debt-search-icon">🔍</span>
            <input type="text" id="ctv-debt-search-input" class="ctv-debt-search-input" placeholder="Tìm tên hoặc SĐT khách hàng...">
          </div>
          <div class="ctv-debt-actions-group">
            <button id="ctv-debt-btn-refresh" type="button" class="ctv-btn-refresh-list" title="Cập nhật danh sách công nợ mới nhất">
              <span>🔄</span> Cập nhật danh sách
            </button>
            <button id="ctv-debt-btn-export-all" type="button" class="ctv-btn-export-all">
              <span>🚀</span> Xuất tất cả (<span id="ctv-debt-total-export-count">0</span> KH)
            </button>
          </div>
        </div>

        <div class="ctv-debt-hint-box" style="margin: 0 20px 14px 20px; padding: 10px 14px; background: #eff6ff; border: 1px solid #bfdbfe; border-radius: 8px; font-size: 12px; color: #1e40af; display: flex; align-items: center; justify-content: space-between; gap: 12px;">
          <div style="line-height: 1.5;">
            📦 <b>Xuất file nén (ZIP):</b> Bấm <b>"Xuất tất cả"</b> sẽ tự động gom toàn bộ các file Excel vào 1 file nén duy nhất (<code>${lastWeekInfo.folderName}.zip</code>). Tải 1 lần là có trọn bộ, giải nén ra là có nguyên thư mục!
          </div>
          <div style="font-size: 11px; color: #64748b; white-space: nowrap;">
            📄 Xuất từng người: Tải thẳng file Excel lẻ không nén
          </div>
        </div>

        <div id="ctv-debt-progress-card" class="ctv-debt-progress-card">
          <div class="ctv-debt-progress-header">
            <span id="ctv-debt-progress-label">Đang chuẩn bị...</span>
            <span id="ctv-debt-progress-count">0/0</span>
          </div>
          <div class="ctv-debt-progress-track">
            <div id="ctv-debt-progress-fill" class="ctv-debt-progress-fill"></div>
          </div>
        </div>

        <div class="ctv-kanban-board">
          <!-- Col 1: Last Week Only -->
          <div class="ctv-kanban-col" data-col="last_week_only">
            <div class="ctv-kanban-col-header ctv-col-header-week">
              <span>📅 Chỉ lấy tuần trước</span>
              <span id="ctv-badge-week-count" class="ctv-kanban-badge">0</span>
            </div>
            <div id="ctv-col-body-week" class="ctv-kanban-col-body" data-col="last_week_only">
              <div style="text-align: center; color: #94a3b8; padding: 20px;">Đang tải...</div>
            </div>
          </div>

          <!-- Col 2: All Data -->
          <div class="ctv-kanban-col" data-col="all_data">
            <div class="ctv-kanban-col-header ctv-col-header-all">
              <span>🌐 Lấy toàn bộ số liệu</span>
              <span id="ctv-badge-all-count" class="ctv-kanban-badge">0</span>
            </div>
            <div id="ctv-col-body-all" class="ctv-kanban-col-body" data-col="all_data">
              <div style="text-align: center; color: #94a3b8; padding: 20px;">Đang tải...</div>
            </div>
          </div>

          <!-- Col 3: Pending -->
          <div class="ctv-kanban-col" data-col="pending">
            <div class="ctv-kanban-col-header ctv-col-header-pending">
              <span>⏳ Chờ phân loại</span>
              <span id="ctv-badge-pending-count" class="ctv-kanban-badge">0</span>
            </div>
            <div id="ctv-col-body-pending" class="ctv-kanban-col-body" data-col="pending">
              <div style="text-align: center; color: #94a3b8; padding: 20px;">Đang tải...</div>
            </div>
          </div>
        </div>
      </div>
    `;

    document.body.appendChild(overlay);

    const closeModal = () => {
      overlay.remove();
      window.removeEventListener('keydown', handleKey);
    };

    const handleKey = (e) => {
      if (e.key === 'Escape' && !isExportingBulk) {
        e.preventDefault();
        closeModal();
      }
    };

    overlay.querySelector('#ctv-debt-close-x').addEventListener('click', closeModal);
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay && !isExportingBulk) closeModal();
    });
    window.addEventListener('keydown', handleKey);

    // Initial Load & Render
    await loadDebtClassifications();
    await refreshDebtDataInModal();

    // Attach Event Listeners
    overlay.querySelector('#ctv-debt-btn-refresh').addEventListener('click', async () => {
      await refreshDebtDataInModal();
    });

    overlay.querySelector('#ctv-debt-search-input').addEventListener('input', (e) => {
      renderKanbanColumns(e.target.value.trim().toLowerCase());
    });

    overlay.querySelector('#ctv-debt-btn-export-all').addEventListener('click', () => {
      startBulkExport();
    });
  }

  /**
   * Refresh debt data and update UI
   */
  async function refreshDebtDataInModal() {
    const overlay = document.getElementById('ctv-debt-export-overlay');
    if (!overlay) return;

    const refreshBtn = overlay.querySelector('#ctv-debt-btn-refresh');
    if (refreshBtn) {
      refreshBtn.disabled = true;
      refreshBtn.innerHTML = `<span>⏳</span> Đang tải...`;
    }

    try {
      await fetchDebtCustomersFromAPI();
      renderKanbanColumns();
      showPosToast(`Đã cập nhật ${debtCustomersCache.length} CTV có công nợ!`, 'success');
    } catch (err) {
      console.error('[CTV Extension] Lỗi tải danh sách nợ:', err);
      showPosToast(`Lỗi: ${err.message}`, 'warning');
    } finally {
      if (refreshBtn) {
        refreshBtn.disabled = false;
        refreshBtn.innerHTML = `<span>🔄</span> Cập nhật danh sách`;
      }
    }
  }

  /**
   * Render Kanban Columns
   */
  function renderKanbanColumns(searchTerm = '') {
    const overlay = document.getElementById('ctv-debt-export-overlay');
    if (!overlay) return;

    const colWeekEl = overlay.querySelector('#ctv-col-body-week');
    const colAllEl = overlay.querySelector('#ctv-col-body-all');
    const colPendingEl = overlay.querySelector('#ctv-col-body-pending');

    const lastWeekSet = new Set(debtClassifications.last_week_only);
    const allDataSet = new Set(debtClassifications.all_data);

    const weekList = [];
    const allList = [];
    const pendingList = [];

    const filtered = debtCustomersCache.filter(c => {
      if (!searchTerm) return true;
      const name = (c.CustomerName || '').toLowerCase();
      const code = (c.CustomerCode || '').toLowerCase();
      const tel = (c.CustomerTel || '').toLowerCase();
      return name.includes(searchTerm) || code.includes(searchTerm) || tel.includes(searchTerm);
    });

    filtered.forEach(c => {
      const cid = c.CustomerID;
      if (lastWeekSet.has(cid)) {
        weekList.push(c);
      } else if (allDataSet.has(cid)) {
        allList.push(c);
      } else {
        pendingList.push(c);
      }
    });

    // Update badges
    overlay.querySelector('#ctv-badge-week-count').innerText = weekList.length;
    overlay.querySelector('#ctv-badge-all-count').innerText = allList.length;
    overlay.querySelector('#ctv-badge-pending-count').innerText = pendingList.length;

    const totalExportable = weekList.length + allList.length;
    const totalCountEl = overlay.querySelector('#ctv-debt-total-export-count');
    if (totalCountEl) totalCountEl.innerText = totalExportable;

    // Render cards
    const emptyHtml = `<div style="text-align: center; color: #94a3b8; padding: 24px 10px; font-size: 13px;">Không có khách hàng nào</div>`;

    colWeekEl.innerHTML = weekList.length > 0 ? weekList.map(c => renderCustomerCardHtml(c, 'last_week_only')).join('') : emptyHtml;
    colAllEl.innerHTML = allList.length > 0 ? allList.map(c => renderCustomerCardHtml(c, 'all_data')).join('') : emptyHtml;
    colPendingEl.innerHTML = pendingList.length > 0 ? pendingList.map(c => renderCustomerCardHtml(c, 'pending')).join('') : emptyHtml;

    attachCardEventListeners(overlay);
  }

  /**
   * Render single customer card HTML
   */
  function renderCustomerCardHtml(c, colType) {
    const cid = c.CustomerID;
    const name = escapeHtml(c.CustomerName || '(Chưa có tên)');
    const code = escapeHtml(c.CustomerCode || '');
    const tel = escapeHtml(c.CustomerTel || '');
    const debt = c.CustomerDebitAmount != null ? c.CustomerDebitAmount : (c.TotalDebitAmount != null ? c.TotalDebitAmount : 0);
    const debtStr = formatVND(debt) + ' đ';

    let moveButtons = '';
    if (colType === 'pending') {
      moveButtons = `
        <button type="button" class="ctv-btn-move" data-move-to="last_week_only" data-cid="${cid}" title="Chỉ lấy số liệu tuần trước">📅 Tuần trước</button>
        <button type="button" class="ctv-btn-move" data-move-to="all_data" data-cid="${cid}" title="Lấy toàn bộ số liệu">🌐 Toàn bộ</button>
      `;
    } else if (colType === 'last_week_only') {
      moveButtons = `
        <button type="button" class="ctv-btn-move" data-move-to="all_data" data-cid="${cid}" title="Chuyển sang lấy toàn bộ">🌐 Sang Toàn bộ</button>
        <button type="button" class="ctv-btn-move" data-move-to="pending" data-cid="${cid}" title="Đưa về chờ phân loại">↩ Bỏ</button>
      `;
    } else if (colType === 'all_data') {
      moveButtons = `
        <button type="button" class="ctv-btn-move" data-move-to="last_week_only" data-cid="${cid}" title="Chuyển sang chỉ lấy tuần trước">📅 Sang Tuần trước</button>
        <button type="button" class="ctv-btn-move" data-move-to="pending" data-cid="${cid}" title="Đưa về chờ phân loại">↩ Bỏ</button>
      `;
    }

    return `
      <div class="ctv-customer-card" id="ctv-card-${cid}" data-cid="${cid}" data-col="${colType}" draggable="true">
        <div class="ctv-card-top">
          <div class="ctv-card-name"><span class="ctv-card-grip" title="Giữ chuột kéo sang cột khác">⋮⋮</span>${name}</div>
          <div class="ctv-card-debt">${debtStr}</div>
        </div>
        <div class="ctv-card-meta">
          <span>Mã: <b>${code}</b></span>
          ${tel ? `<span>SĐT: ${tel}</span>` : ''}
        </div>
        <div class="ctv-card-actions">
          <div class="ctv-card-moves">
            ${moveButtons}
          </div>
          <button type="button" class="ctv-btn-export-single" data-cid="${cid}" data-col="${colType}" draggable="false">
            <span>📥</span> Xuất
          </button>
        </div>
      </div>
    `;
  }

  /**
   * Attach card button event listeners (Move & Export) + Drag and Drop
   */
  function attachCardEventListeners(container) {
    // 1. Drag and Drop events for cards
    const cards = container.querySelectorAll('.ctv-customer-card');
    cards.forEach(card => {
      card.addEventListener('dragstart', (e) => {
        const cid = card.getAttribute('data-cid');
        const fromCol = card.getAttribute('data-col');
        e.dataTransfer.setData('text/plain', cid);
        e.dataTransfer.effectAllowed = 'move';
        card.classList.add('ctv-card-dragging');
      });

      card.addEventListener('dragend', () => {
        card.classList.remove('ctv-card-dragging');
        container.querySelectorAll('.ctv-kanban-col, .ctv-kanban-col-body').forEach(el => {
          el.classList.remove('ctv-drag-over');
        });
      });
    });

    // 2. Drop target events for Kanban columns
    const columns = container.querySelectorAll('.ctv-kanban-col');
    columns.forEach(col => {
      const colBody = col.querySelector('.ctv-kanban-col-body');
      const targetCol = col.getAttribute('data-col');

      const handleDragOver = (e) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        col.classList.add('ctv-drag-over');
        if (colBody) colBody.classList.add('ctv-drag-over');
      };

      const handleDragLeave = (e) => {
        if (!col.contains(e.relatedTarget)) {
          col.classList.remove('ctv-drag-over');
          if (colBody) colBody.classList.remove('ctv-drag-over');
        }
      };

      const handleDrop = async (e) => {
        e.preventDefault();
        col.classList.remove('ctv-drag-over');
        if (colBody) colBody.classList.remove('ctv-drag-over');

        const cid = e.dataTransfer.getData('text/plain');
        if (!cid) return;

        // Cập nhật phân loại giữa các cột
        debtClassifications.last_week_only = debtClassifications.last_week_only.filter(id => id !== cid);
        debtClassifications.all_data = debtClassifications.all_data.filter(id => id !== cid);

        if (targetCol === 'last_week_only') {
          debtClassifications.last_week_only.push(cid);
        } else if (targetCol === 'all_data') {
          debtClassifications.all_data.push(cid);
        }
        // Nếu targetCol === 'pending', chỉ cần lọc bỏ khỏi 2 danh sách trên

        await saveDebtClassifications(debtClassifications);
        renderKanbanColumns(container.querySelector('#ctv-debt-search-input')?.value.trim().toLowerCase());
      };

      col.addEventListener('dragover', handleDragOver);
      col.addEventListener('dragleave', handleDragLeave);
      col.addEventListener('drop', handleDrop);
    });

    // 3. Move buttons
    container.querySelectorAll('.ctv-btn-move').forEach(btn => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const cid = btn.getAttribute('data-cid');
        const targetCol = btn.getAttribute('data-move-to');

        // Remove from existing
        debtClassifications.last_week_only = debtClassifications.last_week_only.filter(id => id !== cid);
        debtClassifications.all_data = debtClassifications.all_data.filter(id => id !== cid);

        if (targetCol === 'last_week_only') {
          debtClassifications.last_week_only.push(cid);
        } else if (targetCol === 'all_data') {
          debtClassifications.all_data.push(cid);
        }

        await saveDebtClassifications(debtClassifications);
        renderKanbanColumns(container.querySelector('#ctv-debt-search-input')?.value.trim().toLowerCase());
      });
    });

    // Single export buttons
    container.querySelectorAll('.ctv-btn-export-single').forEach(btn => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const cid = btn.getAttribute('data-cid');
        const col = btn.getAttribute('data-col');
        const customer = debtCustomersCache.find(c => c.CustomerID === cid);
        if (!customer) return;

        btn.classList.add('loading');
        btn.innerHTML = `<span>⏳</span> Đang xuất...`;

        try {
          const exportType = col === 'all_data' ? 'all_data' : 'last_week_only';
          const filename = await exportCustomerFile(customer, exportType);
          btn.classList.remove('loading');
          btn.classList.add('success');
          btn.innerHTML = `<span>✓</span> Đã tải`;
          showPosToast(`Đã xuất file: ${filename}`, 'success');
          setTimeout(() => {
            btn.classList.remove('success');
            btn.innerHTML = `<span>📥</span> Xuất`;
          }, 3000);
        } catch (err) {
          console.error('[CTV Extension] Lỗi xuất file khách hàng:', err);
          btn.classList.remove('loading');
          btn.innerHTML = `<span>✗</span> Lỗi`;
          showPosToast(`Lỗi xuất file ${customer.CustomerName}: ${err.message}`, 'warning');
          setTimeout(() => {
            btn.innerHTML = `<span>📥</span> Xuất`;
          }, 3000);
        }
      });
    });
  }

  /**
   * Bulk Export All classified customers directly into ONE folder in Downloads (No ZIP)
   */
  async function startBulkExport() {
    if (isExportingBulk) return;

    const lastWeekSet = new Set(debtClassifications.last_week_only);
    const allDataSet = new Set(debtClassifications.all_data);

    const queue = [];
    debtCustomersCache.forEach(c => {
      const cid = c.CustomerID;
      if (lastWeekSet.has(cid)) {
        queue.push({ customer: c, type: 'last_week_only' });
      } else if (allDataSet.has(cid)) {
        queue.push({ customer: c, type: 'all_data' });
      }
    });

    if (queue.length === 0) {
      showPosToast('Không có khách hàng nào trong cột Tuần trước hoặc Toàn bộ để xuất!', 'warning');
      return;
    }

    const overlay = document.getElementById('ctv-debt-export-overlay');
    if (!overlay) return;

    const progressCard = overlay.querySelector('#ctv-debt-progress-card');
    const progressLabel = overlay.querySelector('#ctv-debt-progress-label');
    const progressCount = overlay.querySelector('#ctv-debt-progress-count');
    const progressFill = overlay.querySelector('#ctv-debt-progress-fill');
    const exportAllBtn = overlay.querySelector('#ctv-debt-btn-export-all');

    isExportingBulk = true;
    exportAllBtn.disabled = true;
    progressCard.style.display = 'block';

    const lastWeekInfo = getLastWeekDateRange();
    const folderName = lastWeekInfo.folderName;

    // Khởi tạo thư viện JSZip để đóng gói toàn bộ file Excel vào 1 file ZIP duy nhất
    const JSZipLib = (typeof window !== 'undefined' && window.JSZip) ? window.JSZip : ((typeof JSZip !== 'undefined') ? JSZip : null);
    const zip = JSZipLib ? new JSZipLib() : null;
    const zipFolder = zip ? zip.folder(folderName) : null;

    isExportingBulk = true;
    exportAllBtn.disabled = true;
    progressCard.style.display = 'block';

    let successCount = 0;
    let failCount = 0;

    for (let i = 0; i < queue.length; i++) {
      const item = queue[i];
      const custName = item.customer.CustomerName || item.customer.CustomerID;
      const percent = Math.round(((i + 1) / queue.length) * 100);

      progressLabel.innerText = `Đang xử lý (${i + 1}/${queue.length}): ${custName}...`;
      progressCount.innerText = `${i + 1}/${queue.length}`;
      progressFill.style.width = `${percent}%`;

      try {
        const fileData = await generateCustomerExcelBuffer(item.customer, item.type);

        if (zipFolder) {
          zipFolder.file(fileData.filename, fileData.buffer);
        } else {
          // Fallback nếu thiếu thư viện JSZip
          downloadBufferAsFile(fileData.buffer, fileData.filename);
        }
        successCount++;
        // Độ trễ nhỏ tránh nghẽn CPU
        await new Promise(r => setTimeout(r, 100));
      } catch (err) {
        console.error(`[CTV Extension] Lỗi xuất khách hàng ${custName}:`, err);
        failCount++;
      }
    }

    if (zip && successCount > 0) {
      progressLabel.innerText = `Đang nén thư mục "${folderName}.zip"...`;
      const zipBlob = await zip.generateAsync({ type: 'blob' });
      downloadBlobAsFile(zipBlob, `${folderName}.zip`);
      progressLabel.innerText = `Hoàn tất! Đã xuất file nén "${folderName}.zip" (${successCount} khách hàng)` + (failCount > 0 ? ` (${failCount} lỗi)` : '');
      showPosToast(`Đã xuất thành công file nén ${folderName}.zip (${successCount} file Excel)!`, 'success');
    } else {
      progressLabel.innerText = `Hoàn tất! Xuất thành công ${successCount}/${queue.length} file.` + (failCount > 0 ? ` (${failCount} lỗi)` : '');
      showPosToast(`Hoàn tất xuất file! Thành công: ${successCount}, Lỗi: ${failCount}`, successCount > 0 ? 'success' : 'warning');
    }

    isExportingBulk = false;
    exportAllBtn.disabled = false;
  }

  /**
   * Inject "Xuất nợ CTV" item into MShopKeeper 9-Dots Menu (#menuScroll)
   */
  function injectMenuItemTo9Dots() {
    const menuScroll = document.getElementById('menuScroll');
    if (!menuScroll) return;

    if (document.getElementById('ctv-menu-item-export')) return;

    const itemWrap = document.createElement('div');
    itemWrap.id = 'ctv-menu-item-export';
    itemWrap.className = 'misa-div item-wrap ctv-menu-export-item';
    itemWrap.title = 'Xuất báo cáo công nợ CTV (Tự động cập nhật danh sách nợ mới nhất)';

    itemWrap.innerHTML = `
      <div class="misa-div menu-item">
        <div class="misa-div menu-icon ctv-export-icon-wrap">
          <span class="ctv-export-icon-emoji">📊</span>
        </div>
        <div class="misa-div menu-label text-center">Xuất nợ CTV</div>
      </div>
    `;

    itemWrap.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      openDebtExportModal();
    });

    menuScroll.appendChild(itemWrap);
  }

  /**
   * Setup Hotkeys (F4 or Alt+K to check duplicate)
   */
  function setupHotkeys() {
    window.addEventListener('keydown', (e) => {
      // F4 key or Alt + K
      if (e.key === 'F4' || (e.altKey && (e.key === 'k' || e.key === 'K'))) {
        e.preventDefault();
        checkDuplicateOrderOnPOS();
      }
    });
  }

  // ==========================================================================
  // GIAO 1 PHẦN (PARTIAL DELIVERY) INTEGRATION
  // ==========================================================================

  const pdIntegration = (function () {
    const Domain = typeof window !== 'undefined' ? window.PartialDeliveryDomain : null;
    const Adapter = typeof window !== 'undefined' ? window.PartialDeliveryAdapter : null;
    const UI = typeof window !== 'undefined' ? window.PartialDeliveryUI : null;

    const isEligible =
      typeof window !== 'undefined' &&
      window === window.top &&
      Domain &&
      Adapter &&
      UI &&
      Adapter.isSupportedHost(window.location.hostname);

    if (!isEligible) {
      return { injectToggle: function () {}, injectMenuItem: function () {} };
    }

    const toggleManager = Adapter.createDraftToggleManager({
      storage: typeof sessionStorage !== 'undefined' ? sessionStorage : null
    });
    let badgeCount = 0;

    function pdSend(action, payload) {
      return new Promise((resolve, reject) => {
        if (typeof chrome === 'undefined' || !chrome.runtime || !chrome.runtime.sendMessage) {
          reject(new Error('Extension runtime không khả dụng.'));
          return;
        }
        chrome.runtime.sendMessage({ action, payload }, (resp) => {
          if (chrome.runtime.lastError) {
            reject(new Error(chrome.runtime.lastError.message));
            return;
          }
          if (!resp || !resp.success) {
            const err = new Error((resp && resp.error) || 'Lỗi xử lý Giao 1 phần.');
            if (resp && resp.code) err.code = resp.code;
            if (resp && resp.payload) err.payload = resp.payload;
            reject(err);
            return;
          }
          resolve(resp.data);
        });
      });
    }

    function getTenant() {
      const creds = getAuthCredentials();
      return { companyCode: creds.companyCode, branchId: creds.branchId };
    }

    function getActor() {
      const creds = getAuthCredentials();
      return {
        name: creds.userName || '',
        userId: creds.userId || '',
        source: creds.token ? 'misa_session' : 'manual_input'
      };
    }

    function getActiveDraftKey() {
      // Try to read active POS invoice tab if present; fallback to 'default'
      const activeTab = document.querySelector('.tab-invoice.active, .pos-tab.active, [data-tab-id].active');
      if (activeTab) {
        const id = activeTab.getAttribute('data-tab-id') || activeTab.innerText;
        if (id && id.trim()) return `tab:${id.trim().slice(0, 40)}`;
      }
      return 'default';
    }

    const api = {
      listRecords: (tenant) => pdSend('PD_LIST_RECORDS', { tenant }),
      getRecordWithEvents: (recordKey) => pdSend('PD_GET_RECORD', { recordKey }),
      getPendingIntents: (tenant) => pdSend('PD_GET_INTENTS', { tenant }),
      reportOutcome: (p) => pdSend('PD_REPORT_OUTCOME', p),
      updateRecipient: (p) => pdSend('PD_UPDATE_RECIPIENT', p),
      updateShippingInfo: (p) => pdSend('PD_UPDATE_SHIPPING_INFO', p),
      markShopHandledExchange: (p) => pdSend('PD_MARK_SHOP_EXCHANGE', p),
      resolveRecordSender: async (record) => {
        if (!record) return { found: false, partialIdentity: true, message: 'Không tìm thấy hồ sơ.' };
        const existingSender = record.shippingConfig && record.shippingConfig.sender;
        if (existingSender && existingSender.customerId && existingSender.name && existingSender.tel && existingSender.address) {
          return {
            found: true,
            source: existingSender.source || 'record_snapshot',
            customerId: existingSender.customerId,
            name: existingSender.name,
            tel: existingSender.tel,
            address: existingSender.address
          };
        }
        const creds = getAuthCredentials();
        let cid = String(record.customerId || (existingSender && existingSender.customerId) || '').trim();
        let fallbackName = String((existingSender && existingSender.name) || record.customerName || '').trim();
        try {
          if (!cid && record.refId && creds && creds.token) {
            const readRes = await Adapter.readInvoiceDetailSafe({ refId: record.refId, creds });
            if (readRes && readRes.status === 'ok' && readRes.data) {
              const rawFooter = Array.isArray(readRes.data.FooterSAInvoiceDetail)
                ? (readRes.data.FooterSAInvoiceDetail[0] || {})
                : (readRes.data.FooterSAInvoiceDetail || readRes.data);
              cid = String(rawFooter.CustomerID || readRes.data.CustomerID || '').trim();
              if (!fallbackName) fallbackName = String(rawFooter.CustomerName || '').trim();
            }
          }
          if (cid && creds && creds.token) {
            const cust = await Adapter.fetchCustomerById({ customerId: cid, creds });
            if (cust && cust.customerId) {
              if (!cust.tel || !cust.address) {
                return {
                  found: false,
                  partialIdentity: true,
                  customerId: cust.customerId,
                  name: cust.name || fallbackName,
                  message: `CTV "${cust.name || fallbackName}" của hóa đơn thiếu SĐT/địa chỉ trên MISA — không thể tick nhận là CTV, vẫn có thể nhập người nhận riêng hoặc để trống.`
                };
              }
              return {
                found: true,
                source: 'misa_invoice_customer',
                customerId: cust.customerId,
                name: cust.name || fallbackName,
                tel: cust.tel,
                address: cust.address
              };
            }
          }
        } catch (err) {
          return {
            found: false,
            partialIdentity: true,
            name: fallbackName,
            message: `Không tải được CTV từ hóa đơn (${err && err.message ? err.message : 'lỗi mạng'}) — vẫn có thể lưu thông tin giao SG local.`
          };
        }
        return {
          found: false,
          partialIdentity: true,
          name: fallbackName,
          message: fallbackName
            ? `Chưa xác minh được đầy đủ SĐT/địa chỉ CTV "${fallbackName}" của hóa đơn — không thể tick nhận là CTV, vẫn có thể lưu thông tin giao SG local.`
            : 'Hóa đơn chưa có thông tin CTV/người gửi — không thể tick nhận là CTV, vẫn có thể lưu thông tin giao SG local.'
        };
      },
      handoverBatch: (p) => pdSend('PD_HANDOVER_BATCH', p),
      listHandoverBatches: (tenant) => pdSend('PD_LIST_HANDOVER_BATCHES', { tenant }),
      closeDeliveryShift: (p) => pdSend('PD_CLOSE_DELIVERY_SHIFT', p),
      undoHandover: (p) => pdSend('PD_UNDO_HANDOVER', p),
      markAllAccepted: (p) => pdSend('PD_MARK_ALL_ACCEPTED', p),
      receiveReturnBatch: (p) => pdSend('PD_RECEIVE_BATCH', p),
      confirmRestock: (p) => pdSend('PD_CONFIRM_RESTOCK', p),
      adjustQuantities: (p) => pdSend('PD_ADJUST_QUANTITIES', p),
      confirmCancel: async (p) => {
        const res = await pdSend('PD_CONFIRM_CANCEL', p);
        refreshBadge();
        return res;
      },
      confirmGoodsCustody: (p) => pdSend('PD_CONFIRM_GOODS_CUSTODY', p),
      exportBackup: (tenant) => pdSend('PD_EXPORT_BACKUP', { tenant }),
      importBackup: (p) => pdSend('PD_IMPORT_BACKUP', p),
      reconcileWithMisa: async ({ recordKey, refId, actor, operationId }) => {
        const creds = getAuthCredentials();
        const readResult = await Adapter.readInvoiceDetailSafe({ refId, creds });
        if (readResult.status === 'error') {
          return { readError: true, message: readResult.message };
        }
        return pdSend('PD_RECONCILE', { recordKey, readResult, actor, operationId });
      },
      addInvoiceByRefId: async ({ refId, tenant, actor }) => {
        const creds = getAuthCredentials();
        const invoiceData = await Adapter.fetchInvoiceDetailFromMisa({ refId, creds });
        const norm = Domain.normalizeMisaInvoiceData(invoiceData);
        if (norm.isMisaCancelled) {
          throw new Error(`Hóa đơn ${norm.refNo || refId} đã bị hủy trên MISA, không thể thêm vào Giao SG.`);
        }
        if (norm.branchId && tenant && tenant.branchId && norm.branchId !== tenant.branchId) {
          throw new Error(`Hóa đơn ${norm.refNo} thuộc chi nhánh khác, không thể thêm.`);
        }
        const res = await pdSend('PD_CREATE_TRACKING', {
          invoiceData,
          tenant,
          actor,
          operationId: `manual_add::${tenant.companyCode}::${tenant.branchId}::${refId}`,
          source: 'manual_invoice_lookup'
        });
        refreshBadge();
        return res;
      },
      retryPendingIntent: async ({ intentId, refId, status, cancelReason, tenant, actor }) => {
        // Fetch authoritative intent (with shippingConfig & generationId) from repository
        const storedIntent = await pdSend('PD_GET_INTENT', { intentId });
        const targetRefId = (storedIntent && storedIntent.refId) || refId;
        const targetStatus = (storedIntent && storedIntent.status) || status;
        const targetShippingConfig = (storedIntent && storedIntent.shippingConfig) || null;
        const targetCancelReason = (storedIntent && storedIntent.cancelReason) || cancelReason;

        if (storedIntent && (storedIntent.companyCode !== tenant.companyCode || storedIntent.branchId !== tenant.branchId)) {
          throw new Error('Intent không khớp chi nhánh/công ty hiện tại.');
        }

        if (targetStatus === 'MISA_CANCELLED_SAVE_FAILED') {
          const recordKey = Domain.buildRecordKey({ companyCode: tenant.companyCode, branchId: tenant.branchId, refId: targetRefId });
          const res = await pdSend('PD_CONFIRM_CANCEL', {
            recordKey,
            source: 'misa_auto_response',
            reason: targetCancelReason || 'Hủy từ MISA save-sync (khôi phục)',
            actor,
            operationId: `auto_cancel::${recordKey}`
          });
          await pdSend('PD_DELETE_INTENT', { intentId }).catch(() => {});
          refreshBadge();
          return res;
        }
        const creds = getAuthCredentials();
        if (targetStatus === 'MISA_UNCERTAIN_RESULT' || targetStatus === 'IN_FLIGHT_SAVE_SYNC') {
          const readRes = await Adapter.readInvoiceDetailSafe({ refId: targetRefId, creds });
          if (readRes.status === 'error') {
            throw new Error(readRes.message || 'Không đọc được MISA.');
          }
          if (readRes.status === 'not_found') {
            throw new Error('Chưa tìm thấy chi tiết hóa đơn trên MISA. Đã giữ thông tin để thử lại; không thanh toán lại khi chưa đối chiếu.');
          }
          Adapter.validateInvoiceDetail(readRes.data, { refId: targetRefId,
            refNo: storedIntent && storedIntent.refNo, branchId: tenant.branchId });
          const res = await pdSend('PD_CREATE_TRACKING', {
            invoiceData: readRes.data,
            tenant,
            actor,
            operationId: `auto_create::${Domain.buildRecordKey({ companyCode: tenant.companyCode, branchId: tenant.branchId, refId: targetRefId })}`,
            source: 'uncertain_intent_recovery',
            shippingConfig: targetShippingConfig
          });
          await pdSend('PD_DELETE_INTENT', { intentId }).catch(() => {});
          refreshBadge();
          return res;
        }
        const invoiceData = await Adapter.fetchInvoiceDetailFromMisa({ refId: targetRefId, creds });
        Adapter.validateInvoiceDetail(invoiceData, { refId: targetRefId,
          refNo: storedIntent && storedIntent.refNo, branchId: tenant.branchId });
        const res = await pdSend('PD_CREATE_TRACKING', {
          invoiceData,
          tenant,
          actor,
          operationId: `auto_create::${Domain.buildRecordKey({ companyCode: tenant.companyCode, branchId: tenant.branchId, refId: targetRefId })}`,
          source: 'pending_intent_recovery',
          shippingConfig: targetShippingConfig
        });
        await pdSend('PD_DELETE_INTENT', { intentId }).catch(() => {});
        refreshBadge();
        return res;
      }
    };

    const MisaEdit = window.PartialDeliveryMisaEdit;
    const misaAmendment = MisaEdit
      ? MisaEdit.createMisaAmendmentCoordinator({
          repo: {
            getRecordWithEvents: (recordKey) => pdSend('PD_GET_RECORD', { recordKey }),
            refreshFromMisaSnapshot: async (p) => {
              const res = await pdSend('PD_REFRESH_FROM_MISA', p);
              refreshBadge();
              return res;
            },
            saveMisaOutbox: (entry) => pdSend('PD_SAVE_MISA_OUTBOX', { entry }),
            getMisaOutbox: (opId) => pdSend('PD_GET_MISA_OUTBOX', { opId }),
            listMisaOutbox: (q) => pdSend('PD_LIST_MISA_OUTBOX', q),
            commitMisaAmendmentFromOutbox: (p) => pdSend('PD_COMMIT_MISA_AMENDMENT', p)
          },
          readInvoiceDetail: ({ refId }) => Adapter.readInvoiceDetailSafe({ refId, creds: getAuthCredentials() }),
          searchInvoicesByCode: ({ query }) => Adapter.searchInvoicesByCode({ query, creds: getAuthCredentials() }),
          getCurrentTenant: getTenant,
          getCurrentActor: getActor,
          capabilities: MisaEdit.MISA_EDIT_CAPABILITIES
        })
      : null;

    const detailMetadataLoader = Adapter.createInvoiceDetailMetadataLoader({
      readDetailFn: ({ refId }) => Adapter.readInvoiceDetailSafe({ refId, creds: getAuthCredentials() }),
      ttlMs: 60000,
      concurrency: 4
    });

    const uiController = UI.createController({
      api,
      getActor,
      getTenant,
      misaAmendment,
      autoCaptureVerified: Adapter.AUTO_CAPTURE_VERIFIED,
      onOpenInvoiceSearch: async (query) => {
        const creds = getAuthCredentials();
        return Adapter.searchInvoicesByCode({ query, creds });
      },
      onFetchInvoicesByDate: async ({ dateStr, page, limit, signal }) => {
        const creds = getAuthCredentials();
        return Adapter.fetchInvoicesByDate({ dateStr, page, limit, creds, signal });
      },
      onGetInvoiceDetail: ({ refId, tenant, forceRefresh }) =>
        detailMetadataLoader.getDetail({ refId, tenant, forceRefresh }),
      onEnqueueInvoiceMetadata: (p) => detailMetadataLoader.enqueueMetadata(p),
      onInvalidateInvoiceCache: (tenant) => detailMetadataLoader.invalidateByTenant(tenant),
      onShowInvoiceDetail: ({ data }) => showInvoiceDetailModal(data, { context: 'giao_sg_invoice_lookup' })
    });

    const autoCaptureController = Adapter.createAutoCaptureController({
      verified: Adapter.AUTO_CAPTURE_VERIFIED,
      toggleManager,
      savePendingIntent: (intent) => pdSend('PD_SAVE_INTENT', { intent }),
      deletePendingIntent: (intentId) => pdSend('PD_DELETE_INTENT', { intentId }),
      fetchInvoiceDetail: (refId) => Adapter.fetchInvoiceDetailFromMisa({ refId, creds: getAuthCredentials(), retryDelaysMs: [] }),
      createTrackingRecord: (p) => pdSend('PD_CREATE_TRACKING', p),
      observeCancelRequest: (p) => pdSend('PD_OBSERVE_CANCEL_REQUEST', p),
      confirmCancel: async (p) => {
        const res = await pdSend('PD_CONFIRM_CANCEL', p);
        refreshBadge();
        return res;
      },
      getCurrentTenant: getTenant,
      getCurrentActor: getActor,
      getActiveDraftKey,
      onCancelPending: (record) => {
        refreshBadge();
        uiController.refreshIfOpen();
        UI.showToast(`Hóa đơn ${record.refNo} đang xác minh hủy trên MISA...`, 'info');
      },
      onCancelConfirmed: (record, idempotentReplay) => {
        refreshBadge();
        uiController.refreshIfOpen();
        if (!idempotentReplay) {
          UI.showToast(`Hóa đơn ${record.refNo} đã chuyển sang Đã hủy trên MISA`, 'warn');
        }
      },
      onCancelFailure: (info) => {
        uiController.refreshIfOpen();
        UI.showToast(info.message, 'warn');
      },
      onCancelSaveFailure: (info) => {
        uiController.refreshIfOpen();
        UI.showToast(info.message, 'error');
      },
      onSuccess: (record, idempotentReplay) => {
        refreshBadge();
        uiController.refreshIfOpen();
        const wrap = document.getElementById('pd-toggle-wrapper');
        if (wrap) wrap.removeAttribute('data-draft-key');
        injectToggle();
        if (!idempotentReplay) {
          UI.showToast(`Đã thêm hóa đơn ${record.refNo} vào theo dõi Giao 1 phần`, 'success');
        }
      },
      onMisaFailure: (info) => {
        UI.showToast(info.message, 'warn');
      },
      onUncertainResult: (info) => {
        uiController.refreshIfOpen();
        UI.showToast(info.message, 'warn');
      },
      onAwaitingDetail: (info) => {
        uiController.refreshIfOpen();
        UI.showToast(info.message, 'warn');
      },
      onSaveFailure: (info) => {
        uiController.refreshIfOpen();
        UI.showToast(info.message, 'error');
      }
    });

    function readSelectedPosCustomer({ selectedDomName, draftKey }) {
      return new Promise((resolve) => {
        const requestId = `customer_${Date.now()}_${Math.random().toString(36).slice(2)}`;
        let timer;
        function finish(value) {
          clearTimeout(timer);
          window.removeEventListener('message', onReply);
          if (getActiveDraftKey() !== draftKey || extractCurrentCustomerFromDOM().trim() !== selectedDomName) {
            resolve({ found: false, reason: 'CONTEXT_CHANGED' });
          } else resolve(value);
        }
        function onReply(event) {
          if (event.source !== window || event.origin !== window.location.origin || !event.data ||
              event.data.type !== '__CTV_SELECTED_CUSTOMER__' || event.data.requestId !== requestId) return;
          const raw = event.data.customer;
          if (!raw || typeof raw !== 'object') return;
          const customer = { found: raw.found === true };
          for (const key of ['customerId', 'name', 'tel', 'address', 'reason']) {
            if (typeof raw[key] === 'string' && raw[key].length <= 2000) customer[key] = raw[key];
          }
          finish(customer);
        }
        window.addEventListener('message', onReply);
        timer = setTimeout(() => finish({ found: false, reason: 'CUSTOMER_MODEL_TIMEOUT' }), 2000);
        window.postMessage({ type: '__CTV_READ_SELECTED_CUSTOMER__', requestId }, window.location.origin);
      });
    }

    const customerResolver = Adapter.createPosCustomerResolver({
      fetchCustomerById: Adapter.fetchCustomerById,
      getCurrentTenant: getTenant,
      getCurrentCreds: getAuthCredentials,
      readSelectedCustomer: readSelectedPosCustomer
    });

    window.addEventListener('message', (event) => {
      if (!Adapter.validateBridgeMessage(event, window.location.origin, window)) return;
      if (event.data.type === '__PD_SAVE_SYNC_REQUEST__') {
        autoCaptureController.handleSaveSyncRequest(event.data.payload);
      } else if (event.data.type === '__PD_SAVE_SYNC_RESPONSE__') {
        Promise.resolve(autoCaptureController.handleSaveSyncResponse(event.data.payload)).catch((err) => {
          UI.showToast(err && err.message ? err.message : 'Lỗi xử lý phản hồi MISA', 'error');
        });
      } else if (event.data.type === '__PD_POS_CUSTOMER_OBSERVED__') {
        customerResolver.recordObservedCustomer({
          ...event.data.payload,
          draftKey: getActiveDraftKey()
        });
      }
    });

    async function refreshBadge() {
      try {
        const recs = await api.listRecords(getTenant());
        const counts = Domain.computeFilterCounts(recs || []);
        badgeCount = counts.menuBadgeCount || 0;
        const badgeEl = document.getElementById('pd-menu-badge-count');
        if (badgeEl) {
          badgeEl.textContent = String(badgeCount);
          badgeEl.style.display = badgeCount > 0 ? 'inline-block' : 'none';
        }
      } catch (e) {}
    }

    const addressProvider =
      typeof window !== 'undefined' && window.PartialDeliveryAddress
        ? window.PartialDeliveryAddress.createAddressProvider({
            transportFn: (url) => pdSend('PD_FETCH_LEGACY_ADDRESS', { url })
          })
        : null;

    function openGiaoSgForm(draftKey, editMode) {
      const st = toggleManager.getState(draftKey);
      UI.openShippingModal({
        draftKey,
        currentConfig: editMode ? st.shippingConfig : null,
        addressProvider,
        getInvoiceAmount: () => {
          if (getActiveDraftKey() !== draftKey) throw new Error('Giỏ hàng đã thay đổi. Vui lòng mở lại Giao SG.');
          return window.CTVInvoiceAmount.readFromPOS(document);
        },
        getPosCustomer: () =>
          customerResolver.resolveSelectedCustomer({
            selectedDomName: extractCurrentCustomerFromDOM(),
            draftKey
          }),
        onSave: (key, normalizedConfig) => {
          toggleManager.setShippingConfig(key, normalizedConfig);
          const wrap = document.getElementById('pd-toggle-wrapper');
          if (wrap) wrap.removeAttribute('data-draft-key');
          injectToggle();
          UI.showToast('Đã lưu thông tin Giao SG cho đơn hiện tại.', 'success');
        },
        onClear: (key) => {
          toggleManager.resetDraft(key);
          const wrap = document.getElementById('pd-toggle-wrapper');
          if (wrap) wrap.removeAttribute('data-draft-key');
          injectToggle();
          UI.showToast('Đã xóa cấu hình Giao SG của đơn hiện tại.', 'info');
        }
      });
    }

    function injectToggle() {
      try {
        const btnRow = findPosPayButtonRow();
        if (!btnRow || !btnRow.parentElement) return;
        const actionRow = ensurePosActionRow(btnRow);

        const draftKey = getActiveDraftKey();
        let wrap = document.getElementById('pd-toggle-wrapper');
        if (!wrap) {
          wrap = document.createElement('div');
          wrap.id = 'pd-toggle-wrapper';
          wrap.className = 'pd-sidebar-wrap';
          actionRow.appendChild(wrap);
        } else if (wrap.parentElement !== actionRow) {
          actionRow.appendChild(wrap);
        }

        if (wrap.getAttribute('data-draft-key') === draftKey && wrap.querySelector('#pd-pos-giao-sg-btn')) {
          return;
        }

        const st = toggleManager.getState(draftKey);
        const isSaved = Boolean(st.enabled && st.shippingConfig);
        wrap.setAttribute('data-draft-key', draftKey);
        wrap.innerHTML = `
          <div class="pd-toggle-row">
            <button type="button" id="pd-pos-giao-sg-btn" class="pd-sg-btn ${isSaved ? 'pd-sg-btn-saved' : ''}">
              <span>${isSaved ? 'GIAO SG • ĐÃ LƯU' : 'GIAO SG'}</span>
            </button>
          </div>
        `;

        // Summary spans the entire action row, rather than the narrow Giao SG column.
        const previousSummary = document.getElementById('pd-sidebar-shipping-summary');
        if (previousSummary) previousSummary.remove();
        if (isSaved) {
          const summary = document.createElement('div');
          summary.id = 'pd-sidebar-shipping-summary';
          summary.className = 'pd-sg-summary';
          summary.innerHTML = `
            <span>COD: <b>${Number(st.shippingConfig.totalCod || 0).toLocaleString('vi-VN')}đ</b> · Giao 1 phần: <b>${st.shippingConfig.allowPartialDelivery ? 'Có' : 'Không'}</b></span>
            <span class="pd-sg-summary-controls">
              <button type="button" class="pd-open-link" id="pd-sg-edit-inline">Sửa</button>
              <button type="button" class="pd-open-link" id="pd-sg-clear-inline">Xóa</button>
            </span>`;
          actionRow.insertBefore(summary, actionRow.firstChild);
        }

        const sgBtn = wrap.querySelector('#pd-pos-giao-sg-btn');
        if (sgBtn) {
          sgBtn.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            openGiaoSgForm(draftKey, isSaved);
          });
        }
        const editInline = actionRow.querySelector('#pd-sg-edit-inline');
        if (editInline) {
          editInline.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            openGiaoSgForm(draftKey, true);
          });
        }
        const clearInline = actionRow.querySelector('#pd-sg-clear-inline');
        if (clearInline) {
          clearInline.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            toggleManager.resetDraft(draftKey);
            wrap.removeAttribute('data-draft-key');
            injectToggle();
          });
        }
        const openBtn = wrap.querySelector('#pd-sidebar-open-board');
        if (openBtn) {
          openBtn.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            uiController.openModal('list');
          });
        }
      } catch (err) {
        console.warn('[PartialDelivery] Giao SG button inject error:', err);
      }
    }

    function injectMenuItem() {
      try {
        const menuScroll = document.getElementById('menuScroll');
        if (!menuScroll) return;
        if (document.getElementById('pd-menu-item-partial')) {
          refreshBadge();
          return;
        }

        const itemWrap = document.createElement('div');
        itemWrap.id = 'pd-menu-item-partial';
        itemWrap.className = 'misa-div item-wrap pd-menu-item';
        itemWrap.title = 'Quản lý đơn Giao SG (Dữ liệu trên máy này)';
        itemWrap.innerHTML = `
          <div class="misa-div menu-item">
            <div class="misa-div menu-icon ctv-export-icon-wrap">
              <span class="ctv-export-icon-emoji">📦</span>
              <span id="pd-menu-badge-count" class="pd-menu-badge" style="display:${badgeCount > 0 ? 'inline-block' : 'none'};">${badgeCount}</span>
            </div>
            <div class="misa-div menu-label text-center">Giao SG</div>
          </div>
        `;
        itemWrap.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          uiController.openModal('list');
        });
        menuScroll.appendChild(itemWrap);
        refreshBadge();
      } catch (err) {
        console.warn('[PartialDelivery] Menu inject error:', err);
      }
    }

    refreshBadge();
    return { injectToggle, injectMenuItem };
  })();

  function setupScanner() {
    const observer = new MutationObserver((mutations) => {
      if (isProcessing) return;

      const isExternal = mutations.some(m => {
        const t = m.target;
        if (!t || !t.closest) return true;
        return !t.closest('.ctv-price-container') && 
               !t.closest('.ctv-floating-action-bar') && 
               !t.closest('.ctv-modal-overlay') &&
               !t.closest('.ctv-invoice-modal-overlay') &&
               !t.closest('.ctv-invoice-clickable') &&
               !t.closest('.ctv-debt-overlay') &&
               !t.closest('.ctv-menu-export-item') &&
               !t.closest('.pd-sidebar-wrap') &&
               !t.closest('.pd-overlay') &&
               !t.closest('.pd-menu-item') &&
               !t.closest('.pd-toast');
      });

      if (!isExternal) return;

      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        processPosDOM();
        injectCheckButtonOnPOS();
        pdIntegration.injectToggle();
        scanAndDecorateInvoiceTable();
        injectMenuItemTo9Dots();
        pdIntegration.injectMenuItem();
      }, 200);
    });

    if (document.body) {
      observer.observe(document.body, { childList: true, subtree: true });
    }

    setInterval(() => {
      if (!isProcessing) {
        processPosDOM();
        injectCheckButtonOnPOS();
        pdIntegration.injectToggle();
        scanAndDecorateInvoiceTable();
        injectMenuItemTo9Dots();
        pdIntegration.injectMenuItem();
      }
    }, 1500);
  }

  if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.onChanged) {
    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (areaName === 'local') {
        if (changes.ctvPrices) {
          ctvPricesCache = changes.ctvPrices.newValue || {};
          processPosDOM();
        }
        if (changes.settings) {
          const settings = changes.settings.newValue || {};
          isEnabled = settings.enabled !== false;
          processPosDOM();
        }
      }
    });
  }

  // Init
  loadStorageData();
  injectCheckButtonOnPOS();
  pdIntegration.injectToggle();
  setupHotkeys();
  setupScanner();
  scanAndDecorateInvoiceTable();
  injectMenuItemTo9Dots();
  pdIntegration.injectMenuItem();
  fetchRecentOrdersFromAPI(); // Warm up cache on page load

})();

