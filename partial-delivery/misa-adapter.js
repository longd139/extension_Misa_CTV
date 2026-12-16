// partial-delivery/misa-adapter.js
// POS Integration Adapter for "Giao 1 phần"
// Scoped to cobedenim.mshopkeeper.vn (and localhost/127.0.0.1 for demo/tests).

(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    const Domain = require('./domain.js');
    module.exports = factory(Domain);
  } else {
    root.PartialDeliveryAdapter = factory(root.PartialDeliveryDomain);
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (Domain) {
  'use strict';

  const AUTO_CAPTURE_CAPABILITIES = Object.freeze({
    uploadg1SaveSyncVerified: true, // Verified from save-sync.txt & save-sync-response.txt
    cancelRequestObserved: true,    // Verified from cancel save-sync request payload
    cancelResponseVerified: true,   // Verified from cancel save-sync response: {"Code":200,"Data":{},"Total":0,"Success":true,"OtherData":[]}
    uploadg2Verified: false,        // Not yet observed
    batchMultiInvoiceVerified: false, // Response only returns single Data.RefNo
    draftRefIdVerified: false       // Live POS DOM draft->RefID correlation not yet observed
  });

  const AUTO_CAPTURE_VERIFIED = AUTO_CAPTURE_CAPABILITIES.uploadg1SaveSyncVerified;
  const ALLOWED_HOSTS = ['cobedenim.mshopkeeper.vn', 'localhost', '127.0.0.1'];
  const ALLOWED_BRIDGE_TYPES = new Set([
    '__PD_SAVE_SYNC_REQUEST__',
    '__PD_SAVE_SYNC_RESPONSE__',
    '__PD_INVOICE_CREATE_RESULT__',
    '__PD_POS_CUSTOMER_OBSERVED__'
  ]);
  const MAX_BRIDGE_MSG_BYTES = 65536;
  const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

  function isSupportedHost(hostname) {
    if (!hostname) return false;
    const h = String(hostname).toLowerCase();
    return ALLOWED_HOSTS.includes(h) || (h.endsWith('.mshopkeeper.vn') && h.startsWith('cobedenim.'));
  }

  /**
   * Manages per-draft / per-tab toggle state.
   * Default is ALWAYS false (OFF) for every new draft/order.
   * Optionally persists per-draft state in sessionStorage (tab-scoped) for reload recovery.
   */
  function createDraftToggleManager(options) {
    const opts = options || {};
    const storage = opts.storage || null;
    const prefix = opts.storageKeyPrefix || 'pd_draft_toggle::';
    const drafts = new Map();

    function loadFromStorage(key) {
      if (!storage) return null;
      try {
        const raw = storage.getItem(`${prefix}${key}`);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          return {
            draftKey: key,
            enabled: Boolean(parsed.enabled),
            pendingIntentId: parsed.pendingIntentId || null,
            shippingConfig: parsed.shippingConfig || null,
            generationId: parsed.generationId || null,
            updatedAt: parsed.updatedAt || null
          };
        }
      } catch (e) {}
      return null;
    }

    function saveToStorage(key, state) {
      if (!storage) return;
      try {
        if (!state.enabled && !state.pendingIntentId && !state.shippingConfig) {
          storage.removeItem(`${prefix}${key}`);
        } else {
          storage.setItem(`${prefix}${key}`, JSON.stringify(state));
        }
      } catch (e) {}
    }

    function getState(draftKey) {
      const key = String(draftKey || 'default');
      if (!drafts.has(key)) {
        const restored = loadFromStorage(key);
        drafts.set(
          key,
          restored || {
            draftKey: key,
            enabled: false,
            pendingIntentId: null,
            shippingConfig: null,
            generationId: null,
            updatedAt: null
          }
        );
      }
      return { ...drafts.get(key) };
    }

    function setEnabled(draftKey, enabled) {
      const key = String(draftKey || 'default');
      const prev = getState(key);
      const next = {
        ...prev,
        enabled: Boolean(enabled),
        updatedAt: new Date().toISOString()
      };
      drafts.set(key, next);
      saveToStorage(key, next);
      return { ...next };
    }

    function setShippingConfig(draftKey, config) {
      const key = String(draftKey || 'default');
      const validation = Domain.validateShippingConfig(config);
      if (!validation.valid) {
        const msg = validation.missingFields.length > 0
          ? `Thiếu thông tin: ${validation.missingFields.join(', ')}`
          : validation.errors.join('; ');
        throw new Error(msg);
      }
      const prev = getState(key);
      const next = {
        ...prev,
        enabled: true,
        shippingConfig: validation.normalizedConfig,
        generationId: prev.generationId || Domain.createId('gen'),
        updatedAt: new Date().toISOString()
      };
      drafts.set(key, next);
      saveToStorage(key, next);
      return { ...next };
    }

    function setPendingIntent(draftKey, intentId) {
      const key = String(draftKey || 'default');
      const prev = getState(key);
      const next = { ...prev, pendingIntentId: intentId || null };
      drafts.set(key, next);
      saveToStorage(key, next);
      return { ...next };
    }

    function resetDraft(draftKey) {
      const key = String(draftKey || 'default');
      const next = {
        draftKey: key,
        enabled: false,
        pendingIntentId: null,
        shippingConfig: null,
        generationId: null,
        updatedAt: new Date().toISOString()
      };
      drafts.set(key, next);
      saveToStorage(key, next);
      return { ...next };
    }

    function getEnabledDraftKeys() {
      const keys = [];
      for (const [k, v] of drafts.entries()) {
        if (v && v.enabled) keys.push(k);
      }
      return keys;
    }

    return {
      getState,
      setEnabled,
      setShippingConfig,
      setPendingIntent,
      resetDraft,
      getEnabledDraftKeys
    };
  }

  /**
   * Validate postMessage from MAIN world -> isolated world.
   * Rejects unexpected origins, oversized payloads, and any credential fields.
   */
  function validateBridgeMessage(event, expectedOrigin, expectedSource) {
    if (!event || !event.data || typeof event.data !== 'object') return false;
    if (expectedSource && event.source !== expectedSource) return false;
    if (expectedOrigin && event.origin && event.origin !== expectedOrigin) return false;
    if (!ALLOWED_BRIDGE_TYPES.has(event.data.type)) return false;

    try {
      const size = JSON.stringify(event.data).length;
      if (size > MAX_BRIDGE_MSG_BYTES) return false;
    } catch (e) {
      return false;
    }

    const p = event.data.payload;
    if (!p || typeof p !== 'object') return false;
    if (p.token || p.authorization || p.cookie || p.headers || p.UploadData) return false;

    return true;
  }

  /**
   * Search MISA invoices by RefNo or RefID using verified endpoints:
   * - SAInvoice/getdetail?refId=...
   * - SaInvoice/pagging
   */
  function validateInvoiceDetail(data, { refId, refNo, branchId } = {}) {
    let detail, snapshot;
    try {
      detail = Domain.unwrapMisaInvoiceData(data);
      snapshot = Domain.normalizeMisaInvoiceData(detail);
    } catch (cause) {
      const error = new Error('MISA chưa trả đủ chi tiết hóa đơn. Hãy đợi vài giây rồi thử lưu lại; không thanh toán lại.');
      error.code = 'INVOICE_DETAIL_NOT_READY';
      throw error;
    }
    if ((refId && snapshot.refId !== refId) || (refNo && snapshot.refNo !== refNo) ||
        (branchId && snapshot.branchId && snapshot.branchId !== branchId)) {
      const error = new Error('Chi tiết MISA trả về không khớp hóa đơn/chi nhánh đang yêu cầu. Chưa lưu theo dõi.');
      error.code = 'INVOICE_IDENTITY_MISMATCH';
      throw error;
    }
    return detail;
  }

  async function fetchInvoiceDetailFromMisa({ refId, creds, fetchFn, origin, retryDelaysMs = [300, 800] }) {
    const f = fetchFn || (typeof fetch === 'function' ? fetch.bind(globalThis) : null);
    if (!f) throw new Error('Fetch API không khả dụng.');
    if (!creds || !creds.token) throw new Error('Chưa có phiên đăng nhập MISA (thiếu token).');

    const baseOrigin = origin || (typeof window !== 'undefined' ? window.location.origin : 'https://cobedenim.mshopkeeper.vn');
    const url = `${baseOrigin}/salecloud/${creds.backend || 'backendg1'}/api/v1/SAInvoice/getdetail?refId=${encodeURIComponent(refId)}`;
    const options = {
      method: 'GET',
      cache: 'no-store',
      credentials: 'include',
      headers: {
        accept: 'application/json, text/plain, */*',
        authorization: `Bearer ${creds.token}`,
        companycode: creds.companyCode,
        'x-misa-branchid': creds.branchId,
        'x-misa-userid': creds.userId || '',
        'x-misa-username': creds.userName || ''
      }
    };
    for (let attempt = 0; ; attempt++) {
      const res = await f(url, options);
      if (!res.ok) throw new Error(`Lỗi tải chi tiết hóa đơn (HTTP ${res.status}).`);
      const json = await res.json();
      if (!json || json.Success !== true) {
        throw new Error((json && (json.ErrorMessage || json.message)) || 'MISA trả về không thành công khi đọc chi tiết hóa đơn.');
      }
      try { return validateInvoiceDetail(json.Data, { refId, branchId: creds.branchId }); }
      catch (error) {
        if (error.code !== 'INVOICE_DETAIL_NOT_READY' || attempt >= retryDelaysMs.length) throw error;
        await sleep(retryDelaysMs[attempt]);
      }
    }
  }

  /**
   * Safe invoice detail reader for reconciliation: separates read/auth/network errors
   * from a valid response indicating the invoice was not found.
   */
  async function readInvoiceDetailSafe({ refId, creds, fetchFn, origin }) {
    const f = fetchFn || (typeof fetch === 'function' ? fetch.bind(globalThis) : null);
    if (!f) return { status: 'error', errorType: 'NO_FETCH', message: 'Fetch API không khả dụng.' };
    if (!creds || !creds.token) {
      return { status: 'error', errorType: 'NO_TOKEN', message: 'Hết phiên đăng nhập MISA (thiếu token).' };
    }

    try {
      const baseOrigin = origin || (typeof window !== 'undefined' ? window.location.origin : 'https://cobedenim.mshopkeeper.vn');
      const url = `${baseOrigin}/salecloud/${creds.backend || 'backendg1'}/api/v1/SAInvoice/getdetail?refId=${encodeURIComponent(refId)}`;
      const res = await f(url, {
        method: 'GET',
        cache: 'no-store',
        credentials: 'include',
        headers: {
          accept: 'application/json, text/plain, */*',
          authorization: `Bearer ${creds.token}`,
          companycode: creds.companyCode,
          'x-misa-branchid': creds.branchId,
          'x-misa-userid': creds.userId || '',
          'x-misa-username': creds.userName || ''
        }
      });

      if (res.status === 401 || res.status === 403) {
        return { status: 'error', errorType: 'AUTH_EXPIRED', message: `Hết phiên MISA (HTTP ${res.status}).` };
      }
      if (res.status === 404) {
        return { status: 'not_found' };
      }
      if (!res.ok) {
        return { status: 'error', errorType: 'HTTP_ERROR', message: `Lỗi đọc MISA (HTTP ${res.status}).` };
      }
      const json = await res.json();
      if (!json || typeof json !== 'object') {
        return { status: 'error', errorType: 'MALFORMED', message: 'Phản hồi MISA không hợp lệ.' };
      }
      if (json.Success && json.Data) {
        return { status: 'ok', data: validateInvoiceDetail(json.Data, { refId, branchId: creds.branchId }) };
      }
      if (json.Success && !json.Data) {
        return { status: 'not_found' };
      }
      return {
        status: 'error',
        errorType: 'BUSINESS_ERROR',
        message: json.ErrorMessage || json.message || 'MISA trả về Success: false khi đọc chi tiết.'
      };
    } catch (err) {
      return { status: 'error', errorType: err.code || 'NETWORK_ERROR', message: err.message || 'Lỗi mạng khi đọc MISA.' };
    }
  }

  async function searchInvoicesByCode({ query, creds, fetchFn, origin }) {
    const q = String(query || '').trim();
    if (!q) throw new Error('Vui lòng nhập mã hóa đơn (RefNo) hoặc RefID.');

    const f = fetchFn || (typeof fetch === 'function' ? fetch.bind(globalThis) : null);
    if (!f) throw new Error('Fetch API không khả dụng.');
    if (!creds || !creds.token) throw new Error('Chưa có phiên đăng nhập MISA (thiếu token).');

    if (UUID_RE.test(q)) {
      const data = await fetchInvoiceDetailFromMisa({ refId: q, creds, fetchFn: f, origin });
      const snap = Domain.normalizeMisaInvoiceData(data);
      return [
        {
          refId: snap.refId,
          refNo: snap.refNo,
          refDate: snap.refDate,
          customerName: snap.customerName,
          totalAmount: snap.totalAmount,
          rawDetail: data
        }
      ];
    }

    const baseOrigin = origin || (typeof window !== 'undefined' ? window.location.origin : 'https://cobedenim.mshopkeeper.vn');
    const url = `${baseOrigin}/salecloud/${creds.backend || 'backendg1'}/api/v1/SaInvoice/pagging`;
    const now = new Date();
    const past = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);

    const payload = {
      Page: 1,
      Limit: 50,
      Sort: JSON.stringify([{ property: 'RefDate', direction: 'DESC' }]),
      Filter: JSON.stringify([
        { ObjectName: 'RefDate', ObjectValue: past.toISOString(), ObjectType: 2, Operator: 4 },
        { ObjectName: 'RefDate', ObjectValue: now.toISOString(), ObjectType: 2, Operator: 6 },
        { ObjectName: 'BranchID', ObjectValue: creds.branchId, ObjectType: 6 }
      ])
    };

    const res = await f(url, {
      method: 'POST',
      credentials: 'include',
      headers: {
        accept: 'application/json, text/plain, */*',
        'content-type': 'application/json;charset=UTF-8',
        authorization: `Bearer ${creds.token}`,
        companycode: creds.companyCode,
        'x-misa-branchid': creds.branchId,
        'x-misa-userid': creds.userId || '',
        'x-misa-username': creds.userName || ''
      },
      body: JSON.stringify(payload)
    });

    if (!res.ok) {
      throw new Error(`Lỗi tìm kiếm hóa đơn (HTTP ${res.status}).`);
    }
    const json = await res.json();
    if (!json || !json.Success || !Array.isArray(json.Data)) {
      throw new Error('Không thể đọc danh sách hóa đơn từ MISA.');
    }

    const qUpper = q.toUpperCase();
    const matches = json.Data.filter((inv) => {
      const refNo = String(inv.RefNo || '').trim().toUpperCase();
      return refNo === qUpper || refNo.includes(qUpper);
    });

    return matches.map((inv) => ({
      refId: inv.RefID,
      refNo: String(inv.RefNo || '').trim(),
      refDate: inv.RefDate || '',
      customerName: inv.CustomerName || '',
      totalAmount: inv.TotalAmount || 0
    }));
  }

  /**
   * Format a Date (or ms timestamp) as YYYY-MM-DD in Asia/Ho_Chi_Minh (UTC+07:00),
   * independent of the host OS timezone.
   */
  function getVietnamDateString(dateInput) {
    const d = dateInput instanceof Date ? dateInput : new Date(dateInput !== undefined ? dateInput : Date.now());
    if (Number.isNaN(d.getTime())) throw new Error('Ngày không hợp lệ.');
    try {
      const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Ho_Chi_Minh',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
      }).formatToParts(d);
      const get = (t) => (parts.find((p) => p.type === t) || {}).value || '';
      const y = get('year');
      const m = get('month');
      const day = get('day');
      if (y && m && day) return `${y}-${m}-${day}`;
    } catch (e) {}
    const vnMs = d.getTime() + 7 * 3600 * 1000;
    const vn = new Date(vnMs);
    const pad = (n) => String(n).padStart(2, '0');
    return `${vn.getUTCFullYear()}-${pad(vn.getUTCMonth() + 1)}-${pad(vn.getUTCDate())}`;
  }

  function shiftVietnamDateString(dateStr, deltaDays) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateStr || '').trim());
    if (!m) throw new Error('Định dạng ngày phải là YYYY-MM-DD.');
    const utc = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + Number(deltaDays || 0)));
    const pad = (n) => String(n).padStart(2, '0');
    return `${utc.getUTCFullYear()}-${pad(utc.getUTCMonth() + 1)}-${pad(utc.getUTCDate())}`;
  }

  function buildMisaDateRange(dateStr) {
    const clean = String(dateStr || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) {
      throw new Error('Định dạng ngày phải là YYYY-MM-DD.');
    }
    return {
      fromDate: `${clean}T00:00:00+07:00`,
      toDate: `${clean}T23:59:59+07:00`
    };
  }

  async function fetchInvoicesByDate({ dateStr, page = 1, limit = 100, creds, fetchFn, origin, signal }) {
    const f = fetchFn || (typeof fetch === 'function' ? fetch.bind(globalThis) : null);
    if (!f) throw new Error('Fetch API không khả dụng.');
    if (!creds || !creds.token) throw new Error('Chưa có phiên đăng nhập MISA (thiếu token).');
    if (!creds.branchId) throw new Error('Thiếu thông tin chi nhánh (BranchID).');

    const range = buildMisaDateRange(dateStr);
    const safePage = Math.max(1, Number(page) || 1);
    const safeLimit = Math.max(1, Math.min(200, Number(limit) || 100));
    const baseOrigin = origin || (typeof window !== 'undefined' ? window.location.origin : 'https://cobedenim.mshopkeeper.vn');
    const url = `${baseOrigin}/salecloud/${creds.backend || 'backendg1'}/api/v1/SaInvoice/pagging`;

    const payload = {
      StorePagging: 2,
      page: safePage,
      PaggingDatas: [
        { ObjectName: 'fromDate', ObjectValue: range.fromDate, ObjectType: 5 },
        { ObjectName: 'toDate', ObjectValue: range.toDate, ObjectType: 5 },
        { ObjectName: 'BranchID', ObjectValue: creds.branchId, ObjectType: 6 },
        { ObjectName: 'TypeSort', ObjectValue: 1, ObjectType: 7 },
        { ObjectName: 'cashierID', ObjectValue: '00000000-0000-0000-0000-000000000000', ObjectType: 6 },
        { ObjectName: 'employeeID', ObjectValue: '00000000-0000-0000-0000-000000000000', ObjectType: 6 },
        { ObjectName: 'isCheckByTaxAccountant', ObjectValue: 'false', ObjectType: 3 },
        { ObjectName: 'listTagID', ObjectValue: '', ObjectType: 1 }
      ],
      Limit: safeLimit,
      Filter: '',
      Sort: '[{"property":"RefDate","direction":"DESC"}]'
    };

    const res = await f(url, {
      method: 'POST',
      credentials: 'include',
      ...(signal ? { signal } : {}),
      headers: {
        accept: 'application/json, text/plain, */*',
        'content-type': 'application/json;charset=UTF-8',
        authorization: `Bearer ${creds.token}`,
        companycode: creds.companyCode,
        'x-misa-branchid': creds.branchId,
        'x-misa-userid': creds.userId || '',
        'x-misa-username': creds.userName || ''
      },
      body: JSON.stringify(payload)
    });

    if (res.status === 401 || res.status === 403) {
      throw new Error(`Hết phiên đăng nhập MISA (HTTP ${res.status}). Vui lòng tải lại trang.`);
    }
    if (!res.ok) {
      throw new Error(`Lỗi tải danh sách hóa đơn (HTTP ${res.status}).`);
    }
    const json = await res.json();
    if (!json || !json.Success || !Array.isArray(json.Data)) {
      throw new Error((json && (json.ErrorMessage || json.message)) || 'MISA trả về không hợp lệ khi tải danh sách hóa đơn.');
    }

    const seen = new Set();
    const items = [];
    for (const inv of json.Data) {
      if (!inv) continue;
      const refId = String(inv.RefID || '').trim();
      if (!refId || seen.has(refId)) continue;
      seen.add(refId);
      const ps = inv.PaymentStatus !== undefined && inv.PaymentStatus !== null && inv.PaymentStatus !== ''
        ? Number(inv.PaymentStatus)
        : null;
      const hasCustName = inv.CustomerName !== undefined && inv.CustomerName !== null;
      const rawTel = inv.CustomerTel !== undefined && inv.CustomerTel !== null
        ? String(inv.CustomerTel).trim()
        : (inv.Tel !== undefined && inv.Tel !== null ? String(inv.Tel).trim() : '');
      items.push({
        refId,
        refNo: String(inv.RefNo || '').trim(),
        refDate: String(inv.RefDate || ''),
        branchId: String(inv.BranchID || creds.branchId || '').trim(),
        paymentStatus: Number.isFinite(ps) ? ps : null,
        paymentStatusDisplay: String(inv.PaymentStatusDisplay || '').trim(),
        isCancelled: ps === 4,
        totalAmount: Number(inv.TotalAmount || 0) || 0,
        cashierName: String(inv.CashierName || '').trim(),
        employeeName: String(inv.EmployeeName || '').trim(),
        customerName: hasCustName ? String(inv.CustomerName).trim() : null,
        customerTel: rawTel
      });
    }

    const rawTotal = Number(json.Total);
    const total = Number.isFinite(rawTotal) && rawTotal >= items.length ? rawTotal : items.length;
    return {
      items,
      total,
      page: safePage,
      limit: safeLimit,
      dateStr: String(dateStr).trim(),
      branchId: creds.branchId
    };
  }

  async function fetchCustomerById({ customerId, creds, fetchFn, origin }) {
    const cid = String(customerId || '').trim();
    if (!cid) throw new Error('Thiếu CustomerID.');
    const f = fetchFn || (typeof fetch === 'function' ? fetch.bind(globalThis) : null);
    if (!f) throw new Error('Fetch API không khả dụng.');
    if (!creds || !creds.token) throw new Error('Chưa có phiên đăng nhập MISA (thiếu token).');

    const baseOrigin = origin || (typeof window !== 'undefined' ? window.location.origin : 'https://cobedenim.mshopkeeper.vn');
    const url = `${baseOrigin}/salecloud/${creds.backend || 'backendg1'}/api/v1/Customer/get-list-by-customerid?CustomerID=${encodeURIComponent(cid)}&BranchID=${encodeURIComponent(creds.branchId)}&listRefID=`;
    const res = await f(url, {
      method: 'GET',
      cache: 'no-store',
      credentials: 'include',
      headers: {
        accept: 'application/json, text/plain, */*',
        authorization: `Bearer ${creds.token}`,
        companycode: creds.companyCode,
        'x-misa-branchid': creds.branchId,
        'x-misa-userid': creds.userId || '',
        'x-misa-username': creds.userName || ''
      }
    });

    if (!res.ok) {
      throw new Error(`Lỗi đọc thông tin khách hàng MISA (HTTP ${res.status}).`);
    }
    const json = await res.json();
    if (!json || json.Code !== 200 || json.Success !== true || !json.Data || typeof json.Data !== 'object') {
      throw new Error((json && (json.ErrorMessage || json.message)) || 'MISA trả về không thành công khi đọc khách hàng.');
    }
    const d = json.Data;
    if (String(d.CustomerID || '').trim() !== cid) {
      throw new Error('CustomerID phản hồi không khớp khách hàng yêu cầu.');
    }
    return {
      customerId: cid,
      name: d.CustomerName !== undefined && d.CustomerName !== null ? String(d.CustomerName).trim() : '',
      tel: d.CustomerTel !== undefined && d.CustomerTel !== null ? String(d.CustomerTel).trim() : '',
      address: d.Address !== undefined && d.Address !== null ? String(d.Address).trim() : ''
    };
  }

  function createPosCustomerResolver({ fetchCustomerById: fetchFn, getCurrentTenant, getCurrentCreds, readSelectedCustomer, cacheTtlMs = 120000 }) {
    const cache = new Map(); // key: companyCode::branchId::customerId -> { data, fetchedAt }
    const observedByDraft = new Map(); // key: draftKey -> { customerId, name, branchId, observedAt }

    function cacheKey(tenant, customerId) {
      return `${tenant.companyCode}::${tenant.branchId}::${customerId}`;
    }

    function recordObservedCustomer({ customerId, name, tel, address, branchId, draftKey }) {
      const tenant = getCurrentTenant();
      if (!customerId) return;
      if (branchId && branchId !== tenant.branchId) return;
      const cid = String(customerId).trim();
      const data = {
        customerId: cid,
        name: name ? String(name).trim() : '',
        tel: tel ? String(tel).trim() : '',
        address: address ? String(address).trim() : ''
      };
      cache.set(cacheKey(tenant, cid), { data, fetchedAt: Date.now() });
      if (draftKey) {
        observedByDraft.set(String(draftKey), {
          customerId: cid,
          name: data.name,
          branchId: branchId || tenant.branchId,
          observedAt: Date.now()
        });
      }
    }

    async function resolveSelectedCustomer({ selectedDomName, draftKey, forceRefresh = false }) {
      const cleanName = String(selectedDomName || '').trim();
      if (!cleanName) {
        return { found: false, reason: 'NO_CUSTOMER_SELECTED', message: 'Chưa thấy khách/CTV được chọn trên POS.' };
      }

      const tenant = getCurrentTenant();
      let live = null;
      if (typeof readSelectedCustomer === 'function') {
        live = await readSelectedCustomer({ selectedDomName: cleanName, draftKey });
        const afterRead = getCurrentTenant();
        if (afterRead.companyCode !== tenant.companyCode || afterRead.branchId !== tenant.branchId ||
            (live && live.reason === 'CONTEXT_CHANGED')) {
          return { found: false, message: 'Khách/giỏ hàng hoặc chi nhánh đã thay đổi. Vui lòng mở lại Giao SG.' };
        }
        if (live && live.found && live.customerId && live.name && live.name.toLowerCase() === cleanName.toLowerCase()) {
          observedByDraft.set(String(draftKey || 'default'), { customerId: live.customerId,
            name: live.name, branchId: tenant.branchId, observedAt: Date.now() });
          // Read details via API below; model identity does not imply cached profile completeness.
          forceRefresh = true;
        } else if (live && live.reason === 'AMBIGUOUS_CUSTOMER_MODEL') {
          return { found: true, partialIdentity: true, name: cleanName, customerId: '',
            warning: 'Có nhiều ID khách khác nhau trong giỏ POS. Vui lòng chọn lại đúng khách rồi thử lại.' };
        }
      }
      const obs = observedByDraft.get(String(draftKey || 'default'));
      const nameMatches = obs && Date.now() - obs.observedAt <= cacheTtlMs && obs.name && obs.name.trim().toLowerCase() === cleanName.toLowerCase();
      const branchMatches = obs && (!obs.branchId || obs.branchId === tenant.branchId);

      if (!obs || !nameMatches || !branchMatches) {
        return {
          found: true,
          partialIdentity: true,
          customerId: '',
          name: cleanName,
          tel: '',
          address: '',
          warning: 'Chưa đọc được ID khách/CTV đang chọn trên POS. Hãy bấm vào tên khách trên POS rồi mở lại Giao SG để thử lại.'
        };
      }

      const key = cacheKey(tenant, obs.customerId);
      const cached = cache.get(key);
      const now = Date.now();
      if (!forceRefresh && cached && now - cached.fetchedAt <= cacheTtlMs) {
        return { found: true, partialIdentity: false, ...cached.data };
      }

      const creds = getCurrentCreds();
      const reader = fetchFn || fetchCustomerById;
      const fresh = await reader({ customerId: obs.customerId, creds });
      if (String(fresh.customerId || '').trim() !== obs.customerId) throw new Error('ID khách phản hồi không khớp khách đang chọn.');
      if (typeof readSelectedCustomer === 'function') {
        const check = await readSelectedCustomer({ selectedDomName: cleanName, draftKey });
        const currentTenant = getCurrentTenant();
        if ((check && (check.reason === 'CONTEXT_CHANGED' ||
            (check.found && check.customerId !== obs.customerId))) ||
            currentTenant.companyCode !== tenant.companyCode || currentTenant.branchId !== tenant.branchId) {
          return { found: false, message: 'Khách/giỏ hàng đã thay đổi khi đang tải. Vui lòng thử lại.' };
        }
      }
      const data = { ...fresh, name: fresh.name || (live && live.name) || cleanName };
      cache.set(key, { data, fetchedAt: Date.now() });
      return { found: true, partialIdentity: false, ...data };
    }

    return {
      recordObservedCustomer,
      resolveSelectedCustomer
    };
  }

  function sleep(ms) {
    return ms > 0 ? new Promise((r) => setTimeout(r, ms)) : Promise.resolve();
  }

  /**
   * Auto-capture controller for SAInvoice/save-sync (and legacy simulated events).
   * Captures request context at send time and correlates response by requestId.
   */
  function createAutoCaptureController({
    verified = AUTO_CAPTURE_VERIFIED,
    cancelResponseVerified = AUTO_CAPTURE_CAPABILITIES.cancelResponseVerified,
    toggleManager,
    savePendingIntent,
    deletePendingIntent,
    fetchInvoiceDetail,
    createTrackingRecord,
    observeCancelRequest,
    confirmCancel,
    getCurrentTenant,
    getCurrentActor,
    getActiveDraftKey,
    retryDelaysMs = [300, 800],
    onSuccess,
    onMisaFailure,
    onUncertainResult,
    onAwaitingDetail,
    onSaveFailure,
    onCancelPending,
    onCancelConfirmed,
    onCancelFailure,
    onCancelSaveFailure
  }) {
    const inFlightRefIds = new Set();
    const requestContexts = new Map();

    async function fetchDetailWithRetry(refId, expected = {}) {
      let lastErr = null;
      const attempts = 1 + (Array.isArray(retryDelaysMs) ? retryDelaysMs.length : 0);
      for (let i = 0; i < attempts; i++) {
        try {
          const data = await fetchInvoiceDetail(refId);
          if (data) return validateInvoiceDetail(data, { refId, ...expected });
          lastErr = new Error('Chi tiết hóa đơn trống.');
        } catch (err) {
          lastErr = err;
        }
        if (i < attempts - 1) {
          await sleep(retryDelaysMs[i] || 0);
        }
      }
      throw lastErr || new Error('Không tải được chi tiết hóa đơn từ MISA.');
    }

    function handleSaveSyncRequest(reqPayload) {
      if (!verified || !reqPayload || !reqPayload.requestId) {
        return { captured: false, reason: 'UNVERIFIED_OR_INVALID' };
      }

      const requestId = reqPayload.requestId;
      const draftKey = String((reqPayload.activeDraftKey || (getActiveDraftKey && getActiveDraftKey()) || 'default'));

      if (reqPayload.parseFailed || !Array.isArray(reqPayload.invoices) || reqPayload.invoices.length === 0) {
        requestContexts.set(requestId, { requestId, draftKey, shouldTrack: false, reason: 'REQUEST_PARSE_FAILED' });
        return { captured: true, shouldTrack: false, reason: 'REQUEST_PARSE_FAILED' };
      }

      if (reqPayload.isBatch || reqPayload.invoices.length > 1) {
        // Batch mapping unverified (response only returns single RefNo) -> fail closed
        requestContexts.set(requestId, { requestId, draftKey, shouldTrack: false, reason: 'BATCH_UNVERIFIED' });
        return { captured: true, shouldTrack: false, reason: 'BATCH_UNVERIFIED' };
      }

      const inv = reqPayload.invoices[0];
      const refId = inv && inv.refId ? String(inv.refId).trim() : '';
      if (!refId) {
        requestContexts.set(requestId, { requestId, draftKey, shouldTrack: false, reason: 'MISSING_REF_ID' });
        return { captured: true, shouldTrack: false, reason: 'MISSING_REF_ID' };
      }

      const tenant = getCurrentTenant();
      const reqCompany = reqPayload.companyCode || tenant.companyCode;
      const reqBranch = inv.branchId || reqPayload.branchId || tenant.branchId;

      if (reqCompany !== tenant.companyCode || reqBranch !== tenant.branchId) {
        requestContexts.set(requestId, { requestId, draftKey, shouldTrack: false, reason: 'TENANT_MISMATCH' });
        return { captured: true, shouldTrack: false, reason: 'TENANT_MISMATCH' };
      }

      // Cancel request branch: independent of toggle and active cart!
      if (inv.operationKind === 'cancel_request') {
        const cancelInfo = {
          requestId,
          paymentStatus: inv.paymentStatus,
          isChangePaymentStatus: inv.isChangePaymentStatus,
          functionInvoice: inv.functionInvoice,
          cancelDate: inv.cancelDate || '',
          cancelReason: inv.cancelReason || ''
        };
        const ctx = {
          requestId,
          kind: 'cancel_request',
          shouldTrack: true,
          refId,
          companyCode: reqCompany,
          branchId: reqBranch,
          cancelInfo,
          responseSettled: false,
          observePromise: null
        };
        requestContexts.set(requestId, ctx);
        if (observeCancelRequest) {
          const actor = getCurrentActor();
          ctx.observePromise = Promise.resolve(
            observeCancelRequest({
              companyCode: reqCompany,
              branchId: reqBranch,
              refId,
              cancelInfo,
              actor,
              operationId: `cancel_req::${reqCompany}::${reqBranch}::${refId}::${requestId}`
            })
          )
            .then((res) => {
              ctx.observeFound = Boolean(res && res.found);
              if (res && res.found && !ctx.responseSettled && onCancelPending) {
                onCancelPending(res.record);
              }
              return res;
            })
            .catch(() => null);
        }
        return { captured: true, kind: 'cancel_request', refId };
      }

      if (inv.operationKind === 'unknown') {
        requestContexts.set(requestId, { requestId, draftKey, shouldTrack: false, reason: 'UNKNOWN_OPERATION_KIND' });
        return { captured: true, shouldTrack: false, reason: 'UNKNOWN_OPERATION_KIND' };
      }

      if (inv.editMode === 2) {
        // Edit of an existing invoice (e.g. partial delivery amendment or POS edit):
        // do NOT create a new tracking record and do NOT reset active draft toggles.
        requestContexts.set(requestId, { requestId, draftKey, shouldTrack: false, reason: 'EDIT_EXISTING_INVOICE' });
        return { captured: true, shouldTrack: false, reason: 'EDIT_EXISTING_INVOICE' };
      }

      const toggleState = toggleManager.getState(draftKey);
      if (!toggleState.enabled) {
        requestContexts.set(requestId, { requestId, draftKey, shouldTrack: false, reason: 'TOGGLE_OFF' });
        return { captured: true, shouldTrack: false, reason: 'TOGGLE_OFF' };
      }

      if (
        draftKey === 'default' &&
        typeof toggleManager.getEnabledDraftKeys === 'function' &&
        toggleManager.getEnabledDraftKeys().length > 1
      ) {
        requestContexts.set(requestId, { requestId, draftKey, shouldTrack: false, reason: 'AMBIGUOUS_DRAFT_KEY' });
        return { captured: true, shouldTrack: false, reason: 'AMBIGUOUS_DRAFT_KEY' };
      }

      const shippingSnapshot = toggleState.shippingConfig
        ? JSON.parse(JSON.stringify(toggleState.shippingConfig))
        : null;
      const intentId = toggleState.pendingIntentId || Domain.createId('intent');
      toggleManager.setPendingIntent(draftKey, intentId);

      const ctx = {
        requestId,
        kind: 'create_or_upsert',
        draftKey,
        generationId: toggleState.generationId || null,
        shippingConfig: shippingSnapshot,
        shouldTrack: true,
        refId,
        companyCode: reqCompany,
        branchId: reqBranch,
        editMode: inv.editMode,
        refType: inv.refType,
        intentId
      };
      requestContexts.set(requestId, ctx);

      // Non-blocking correlation intent persistence (includes shippingConfig for reload recovery)
      if (savePendingIntent) {
        savePendingIntent({
          intentId,
          draftKey,
          generationId: ctx.generationId,
          shippingConfig: shippingSnapshot,
          companyCode: reqCompany,
          branchId: reqBranch,
          refId,
          status: 'IN_FLIGHT_SAVE_SYNC',
          createdAt: new Date().toISOString()
        }).catch(() => {});
      }

      return { captured: true, shouldTrack: true, kind: 'create_or_upsert', refId, draftKey };
    }

    async function handleSaveSyncResponse(respPayload) {
      if (!verified || !respPayload || !respPayload.requestId) {
        return { handled: false, reason: 'UNVERIFIED_OR_INVALID' };
      }

      const ctx = requestContexts.get(respPayload.requestId);
      requestContexts.delete(respPayload.requestId);

      if (!ctx || !ctx.shouldTrack) {
        return { handled: false, reason: (ctx && ctx.reason) || 'NO_MATCHING_INTENT' };
      }

      if (ctx.kind === 'cancel_request') {
        ctx.responseSettled = true;
        if (ctx.observePromise) {
          await ctx.observePromise;
        }
        if (ctx.observeFound === false) {
          return { handled: false, reason: 'CANCEL_UNTRACKED_INVOICE', refId: ctx.refId };
        }
        if (!cancelResponseVerified) {
          return {
            handled: true,
            outcome: 'CANCEL_AWAITING_MANUAL_VERIFICATION',
            refId: ctx.refId
          };
        }

        const isUncertain = Boolean(respPayload.networkError || !respPayload.httpOk || respPayload.isMalformedJson);
        const isDefiniteCancelFail = !isUncertain && !(respPayload.Success === true && respPayload.Code === 200);

        if (isUncertain || isDefiniteCancelFail) {
          if (onCancelFailure) {
            onCancelFailure({
              refId: ctx.refId,
              uncertain: isUncertain,
              message: isUncertain
                ? 'Chưa rõ kết quả hủy trên MISA (lỗi mạng/HTTP/JSON). Giữ trạng thái Đang xác minh hủy.'
                : (respPayload.ErrorMessage || 'MISA từ chối hủy hóa đơn.')
            });
          }
          return { handled: true, outcome: 'CANCEL_RESPONSE_FAILED', uncertain: isUncertain, refId: ctx.refId };
        }

        const dedupKey = Domain.buildRecordKey({
          companyCode: ctx.companyCode,
          branchId: ctx.branchId,
          refId: ctx.refId
        });
        if (!confirmCancel) {
          return { handled: false, reason: 'NO_CONFIRM_CANCEL_HANDLER' };
        }

        try {
          const res = await confirmCancel({
            recordKey: dedupKey,
            source: 'misa_auto_response',
            reason: (ctx.cancelInfo && ctx.cancelInfo.cancelReason) || 'Hủy từ MISA save-sync',
            actor: getCurrentActor(),
            operationId: `auto_cancel::${dedupKey}`
          });
          if (res && res.record && onCancelConfirmed) {
            onCancelConfirmed(res.record, Boolean(res.idempotentReplay));
          }
          return {
            handled: true,
            outcome: 'CANCEL_CONFIRMED',
            record: res && res.record,
            idempotentReplay: Boolean(res && res.idempotentReplay)
          };
        } catch (err) {
          // If record not found (e.g. observeCancelRequest wasn't wired), do not create or error
          if (err && /Không tìm thấy hồ sơ/i.test(err.message || '')) {
            return { handled: false, reason: 'CANCEL_UNTRACKED_INVOICE', refId: ctx.refId };
          }
          if (savePendingIntent) {
            await savePendingIntent({
              intentId: `cancel_err::${dedupKey}`,
              companyCode: ctx.companyCode,
              branchId: ctx.branchId,
              refId: ctx.refId,
              cancelReason: (ctx.cancelInfo && ctx.cancelInfo.cancelReason) || 'Hủy từ MISA save-sync',
              status: 'MISA_CANCELLED_SAVE_FAILED',
              error: err.message || 'Lỗi cập nhật trạng thái hủy vào DB',
              createdAt: new Date().toISOString()
            }).catch(() => {});
          }
          if (onCancelSaveFailure) {
            onCancelSaveFailure({
              refId: ctx.refId,
              recordKey: dedupKey,
              error: err.message,
              message: 'MISA đã hủy, chưa cập nhật được theo dõi. Không cần hủy lại; hãy thử lưu lại trong Giao 1 phần.'
            });
          }
          return { handled: true, outcome: 'CANCEL_SAVE_FAILED_AFTER_MISA_SUCCESS', refId: ctx.refId, error: err.message };
        }
      }

      const isUncertain = Boolean(respPayload.networkError || !respPayload.httpOk || respPayload.isMalformedJson);
      const isBusinessSuccess = Boolean(
        !isUncertain &&
        respPayload.Success === true &&
        respPayload.Code === 200 &&
        respPayload.Data &&
        typeof respPayload.Data.RefNo === 'string' &&
        respPayload.Data.RefNo.trim().length > 0
      );

      if (isUncertain) {
        // Network/HTTP/JSON error: do NOT assume payment failed and do NOT delete pending intent!
        if (savePendingIntent && ctx.intentId) {
          await savePendingIntent({
            intentId: ctx.intentId,
            draftKey: ctx.draftKey,
            generationId: ctx.generationId || null,
            shippingConfig: ctx.shippingConfig || null,
            companyCode: ctx.companyCode,
            branchId: ctx.branchId,
            refId: ctx.refId,
            status: 'MISA_UNCERTAIN_RESULT',
            error: respPayload.errorMessage || 'Mất kết nối hoặc lỗi phản hồi từ MISA',
            createdAt: new Date().toISOString()
          }).catch(() => {});
        }
        if (onUncertainResult) {
          onUncertainResult({
            draftKey: ctx.draftKey,
            refId: ctx.refId,
            message: 'Chưa rõ kết quả từ MISA (lỗi mạng/HTTP). Đã giữ RefID để kiểm tra lại trong Giao SG, không bấm thanh toán lại ngay.'
          });
        }
        return { handled: true, outcome: 'MISA_UNCERTAIN_RESULT', refId: ctx.refId };
      }

      if (!isBusinessSuccess) {
        if (deletePendingIntent && ctx.intentId) {
          await deletePendingIntent(ctx.intentId).catch(() => {});
        }
        if (onMisaFailure) {
          onMisaFailure({
            draftKey: ctx.draftKey,
            refId: ctx.refId,
            message: respPayload.ErrorMessage || respPayload.errorMessage || 'Thanh toán MISA chưa thành công. Giữ nguyên cấu hình Giao SG để thử lại.'
          });
        }
        return { handled: true, outcome: 'MISA_FAILED' };
      }

      const refId = ctx.refId;
      const refNo = respPayload.Data.RefNo.trim();
      const dedupKey = Domain.buildRecordKey({
        companyCode: ctx.companyCode,
        branchId: ctx.branchId,
        refId
      });

      if (inFlightRefIds.has(dedupKey)) {
        return { handled: true, outcome: 'DUPLICATE_IN_FLIGHT' };
      }
      inFlightRefIds.add(dedupKey);

      try {
        let invoiceData;
        try {
          invoiceData = await fetchDetailWithRetry(refId, { refNo, branchId: ctx.branchId });
        } catch (detailErr) {
          if (savePendingIntent) {
            await savePendingIntent({
              intentId: ctx.intentId,
              draftKey: ctx.draftKey,
              generationId: ctx.generationId || null,
              shippingConfig: ctx.shippingConfig || null,
              companyCode: ctx.companyCode,
              branchId: ctx.branchId,
              refId,
              refNo,
              status: 'MISA_SUCCEEDED_AWAITING_DETAIL',
              error: detailErr.message || 'Chưa tải được chi tiết hóa đơn',
              createdAt: new Date().toISOString()
            }).catch(() => {});
          }
          if (onAwaitingDetail) {
            onAwaitingDetail({
              draftKey: ctx.draftKey,
              refId,
              refNo,
              error: detailErr.message,
              message: `Hóa đơn ${refNo} đã thành công, chưa tải được chi tiết từ MISA. Không bấm thanh toán lại; hãy thử tải lại trong Giao 1 phần.`
            });
          }
          return { handled: true, outcome: 'MISA_SUCCEEDED_AWAITING_DETAIL', refId, refNo };
        }

        // Verify getdetail matches request RefID, BranchID, and response RefNo
        const snap = Domain.normalizeMisaInvoiceData(invoiceData);
        if (snap.refId !== refId) {
          throw new Error(`RefID chi tiết (${snap.refId}) không khớp request (${refId}).`);
        }
        if (snap.branchId && snap.branchId !== ctx.branchId) {
          throw new Error(`BranchID chi tiết (${snap.branchId}) không khớp (${ctx.branchId}).`);
        }
        if (snap.refNo && refNo && snap.refNo !== refNo) {
          throw new Error(`RefNo chi tiết (${snap.refNo}) không khớp response (${refNo}).`);
        }

        const actor = getCurrentActor();
        const opId = `auto_create::${dedupKey}`;
        const result = await createTrackingRecord({
          invoiceData,
          tenant: { companyCode: ctx.companyCode, branchId: ctx.branchId },
          actor,
          operationId: opId,
          source: 'pos_save_sync_auto',
          shippingConfig: ctx.shippingConfig || null
        });

        // Reset only the draft that triggered this request
        toggleManager.resetDraft(ctx.draftKey);
        if (deletePendingIntent && ctx.intentId) {
          await deletePendingIntent(ctx.intentId).catch(() => {});
        }

        if (onSuccess) {
          onSuccess(result.record, result.idempotentReplay, ctx.draftKey);
        }
        return {
          handled: true,
          outcome: 'SAVED',
          record: result.record,
          idempotentReplay: result.idempotentReplay
        };
      } catch (err) {
        if (savePendingIntent) {
          await savePendingIntent({
            intentId: ctx.intentId,
            draftKey: ctx.draftKey,
            generationId: ctx.generationId || null,
            shippingConfig: ctx.shippingConfig || null,
            companyCode: ctx.companyCode,
            branchId: ctx.branchId,
            refId,
            refNo,
            status: 'MISA_SUCCEEDED_SAVE_FAILED',
            error: err.message || 'Lỗi lưu hồ sơ theo dõi',
            createdAt: new Date().toISOString()
          }).catch(() => {});
        }
        if (onSaveFailure) {
          onSaveFailure({
            draftKey: ctx.draftKey,
            refId,
            refNo,
            error: err.message || 'Lỗi lưu hồ sơ',
            message: `Hóa đơn ${refNo} đã thành công, chưa lưu được theo dõi. Không bấm thanh toán lại; hãy thử lưu lại hoặc thêm từ mã hóa đơn.`
          });
        }
        return { handled: true, outcome: 'SAVE_FAILED_AFTER_MISA_SUCCESS', refId, refNo, error: err.message };
      } finally {
        inFlightRefIds.delete(dedupKey);
      }
    }

    async function preparePaymentIntent({ draftKey, cartSnapshot }) {
      const state = toggleManager.getState(draftKey);
      if (!state.enabled) return null;
      const tenant = getCurrentTenant();
      const intent = {
        intentId: Domain.createId('intent'),
        draftKey: String(draftKey || 'default'),
        companyCode: tenant.companyCode,
        branchId: tenant.branchId,
        cartSnapshot: cartSnapshot || null,
        status: 'PENDING_PAYMENT',
        createdAt: new Date().toISOString()
      };
      if (savePendingIntent) {
        await savePendingIntent(intent);
      }
      toggleManager.setPendingIntent(draftKey, intent.intentId);
      return intent;
    }

    async function handlePaymentResponse({ draftKey, httpOk, responseBody, companyCode, branchId }) {
      if (!verified) {
        return { handled: false, reason: 'AUTO_CAPTURE_UNVERIFIED' };
      }
      const state = toggleManager.getState(draftKey);
      if (!state.enabled && !state.pendingIntentId) {
        return { handled: false, reason: 'TOGGLE_OFF' };
      }
      const isBusinessSuccess = Boolean(
        httpOk &&
        responseBody &&
        responseBody.Success === true &&
        responseBody.Data &&
        responseBody.Data.RefID
      );
      if (!isBusinessSuccess) {
        if (onMisaFailure) {
          onMisaFailure({
            draftKey,
            message: (responseBody && (responseBody.ErrorMessage || responseBody.message)) || 'Thanh toán MISA chưa thành công.'
          });
        }
        return { handled: true, outcome: 'MISA_FAILED' };
      }
      const refId = String(responseBody.Data.RefID).trim();
      const tenant = getCurrentTenant();
      if ((companyCode && companyCode !== tenant.companyCode) || (branchId && branchId !== tenant.branchId)) {
        return { handled: false, reason: 'TENANT_MISMATCH' };
      }
      const dedupKey = Domain.buildRecordKey({ companyCode: tenant.companyCode, branchId: tenant.branchId, refId });
      try {
        let invoiceData = responseBody.Data;
        if (!Array.isArray(invoiceData.SAInvoiceDetails) || invoiceData.SAInvoiceDetails.length === 0) {
          invoiceData = await fetchDetailWithRetry(refId);
        }
        const actor = getCurrentActor();
        const result = await createTrackingRecord({
          invoiceData,
          tenant,
          actor,
          operationId: `auto_create::${dedupKey}`,
          source: 'pos_auto_capture'
        });
        if (state.pendingIntentId && deletePendingIntent) {
          await deletePendingIntent(state.pendingIntentId).catch(() => {});
        }
        toggleManager.resetDraft(draftKey);
        if (onSuccess) onSuccess(result.record, result.idempotentReplay);
        return { handled: true, outcome: 'SAVED', record: result.record, idempotentReplay: result.idempotentReplay };
      } catch (err) {
        if (savePendingIntent) {
          await savePendingIntent({
            intentId: state.pendingIntentId || Domain.createId('intent_err'),
            draftKey: String(draftKey || 'default'),
            companyCode: tenant.companyCode,
            branchId: tenant.branchId,
            refId,
            status: 'MISA_SUCCEEDED_SAVE_FAILED',
            error: err.message,
            createdAt: new Date().toISOString()
          }).catch(() => {});
        }
        if (onSaveFailure) {
          onSaveFailure({
            draftKey,
            refId,
            error: err.message,
            message: `Hóa đơn đã thành công (${refId}), chưa lưu được theo dõi. Không bấm thanh toán lại; hãy thử lưu lại hoặc thêm từ mã hóa đơn.`
          });
        }
        return { handled: true, outcome: 'SAVE_FAILED_AFTER_MISA_SUCCESS', refId, error: err.message };
      }
    }

    return {
      preparePaymentIntent,
      handlePaymentResponse,
      handleSaveSyncRequest,
      handleSaveSyncResponse
    };
  }

  /**
   * Shared, tenant-scoped invoice detail & customer metadata loader/cache.
   * - Dedupes in-flight getdetail promises between table metadata hydration and clicking Số HĐ.
   * - Limits concurrent background requests (default 4).
   * - Never stores auth tokens or credentials.
   */
  function createInvoiceDetailMetadataLoader({ readDetailFn, ttlMs = 60000, concurrency = 4 }) {
    const cache = new Map(); // cacheKey -> { data, customerName, customerTel, fetchedAt }
    const inFlight = new Map(); // cacheKey -> Promise

    function getCacheKey(tenant, refId) {
      const c = (tenant && tenant.companyCode) || '';
      const b = (tenant && tenant.branchId) || '';
      return `${c}::${b}::${String(refId || '').trim()}`;
    }

    function extractCustomerFromDetail(data) {
      if (!data || typeof data !== 'object') return { customerName: '', customerTel: '' };
      const footer = Array.isArray(data.FooterSAInvoiceDetail)
        ? (data.FooterSAInvoiceDetail[0] || {})
        : (data.FooterSAInvoiceDetail && typeof data.FooterSAInvoiceDetail === 'object' ? data.FooterSAInvoiceDetail : data);
      const customerName = String(
        (footer.CustomerName !== undefined ? footer.CustomerName : data.CustomerName) || ''
      ).trim();
      const rawTel = footer.Tel !== undefined && footer.Tel !== null
        ? footer.Tel
        : (footer.CustomerTel !== undefined ? footer.CustomerTel : (data.Tel !== undefined ? data.Tel : data.CustomerTel));
      const customerTel = rawTel !== undefined && rawTel !== null ? String(rawTel).trim() : '';
      return { customerName, customerTel };
    }

    async function getDetail({ refId, tenant, forceRefresh = false }) {
      const cleanRefId = String(refId || '').trim();
      if (!cleanRefId) throw new Error('Thiếu RefID hóa đơn.');
      const key = getCacheKey(tenant, cleanRefId);

      if (!forceRefresh && cache.has(key)) {
        const entry = cache.get(key);
        if (Date.now() - entry.fetchedAt < ttlMs) {
          return { status: 'ok', cached: true, ...entry };
        }
      }

      if (inFlight.has(key)) {
        return inFlight.get(key);
      }

      const promise = (async () => {
        const res = await readDetailFn({ refId: cleanRefId, tenant });
        if (!res || res.status !== 'ok' || !res.data) {
          throw new Error((res && res.message) || 'Không tải được chi tiết hóa đơn từ MISA.');
        }
        const footer = Array.isArray(res.data.FooterSAInvoiceDetail)
          ? (res.data.FooterSAInvoiceDetail[0] || {})
          : (res.data.FooterSAInvoiceDetail || res.data);
        const detRefId = String(footer.RefID || res.data.RefID || '').trim();
        const detBranch = String(footer.BranchID || res.data.BranchID || '').trim();
        if (detRefId && detRefId !== cleanRefId) {
          throw new Error(`RefID chi tiết (${detRefId}) không khớp (${cleanRefId}).`);
        }
        if (tenant && tenant.branchId && detBranch && detBranch !== tenant.branchId) {
          throw new Error(`Chi nhánh chi tiết (${detBranch}) không khớp (${tenant.branchId}).`);
        }
        const cust = extractCustomerFromDetail(res.data);
        const entry = {
          data: res.data,
          customerName: cust.customerName,
          customerTel: cust.customerTel,
          fetchedAt: Date.now()
        };
        cache.set(key, entry);
        return { status: 'ok', cached: false, ...entry };
      })();

      inFlight.set(key, promise);
      try {
        return await promise;
      } finally {
        inFlight.delete(key);
      }
    }

    function enqueueMetadata({ items, tenant, scopeId, onItemUpdated, isScopeActive }) {
      const pending = [];
      for (const it of items || []) {
        if (!it || !it.refId) continue;
        if (it.customerName !== null && it.customerName !== undefined) continue;
        const key = getCacheKey(tenant, it.refId);
        if (cache.has(key) && Date.now() - cache.get(key).fetchedAt < ttlMs) {
          const entry = cache.get(key);
          if (onItemUpdated) {
            onItemUpdated(it.refId, { status: 'loaded', customerName: entry.customerName, customerTel: entry.customerTel }, scopeId);
          }
          continue;
        }
        pending.push(it.refId);
      }
      if (pending.length === 0) return Promise.resolve();

      let cursor = 0;
      const workerCount = Math.min(Math.max(1, Number(concurrency) || 4), pending.length);
      const workers = [];
      for (let w = 0; w < workerCount; w += 1) {
        workers.push(
          (async () => {
            while (cursor < pending.length) {
              if (isScopeActive && !isScopeActive(scopeId)) return;
              const idx = cursor;
              cursor += 1;
              const refId = pending[idx];
              try {
                const detailRes = await getDetail({ refId, tenant });
                if (isScopeActive && !isScopeActive(scopeId)) return;
                if (onItemUpdated) {
                  onItemUpdated(refId, { status: 'loaded', customerName: detailRes.customerName, customerTel: detailRes.customerTel }, scopeId);
                }
              } catch (err) {
                if (isScopeActive && !isScopeActive(scopeId)) return;
                if (onItemUpdated) {
                  onItemUpdated(refId, { status: 'error', error: err.message || 'Chưa tải được' }, scopeId);
                }
              }
            }
          })()
        );
      }
      return Promise.all(workers);
    }

    function invalidateRefId(tenant, refId) {
      cache.delete(getCacheKey(tenant, refId));
    }

    function invalidateByTenant(tenant) {
      if (!tenant) {
        cache.clear();
        return;
      }
      const prefix = `${tenant.companyCode || ''}::${tenant.branchId || ''}::`;
      for (const k of Array.from(cache.keys())) {
        if (k.startsWith(prefix)) cache.delete(k);
      }
    }

    return {
      getDetail,
      enqueueMetadata,
      invalidateRefId,
      invalidateByTenant
    };
  }

  return {
    AUTO_CAPTURE_CAPABILITIES,
    AUTO_CAPTURE_VERIFIED,
    isSupportedHost,
    createDraftToggleManager,
    validateBridgeMessage,
    validateInvoiceDetail,
    fetchInvoiceDetailFromMisa,
    fetchCustomerById,
    createPosCustomerResolver,
    readInvoiceDetailSafe,
    searchInvoicesByCode,
    getVietnamDateString,
    shiftVietnamDateString,
    buildMisaDateRange,
    fetchInvoicesByDate,
    createInvoiceDetailMetadataLoader,
    createAutoCaptureController
  };
});
