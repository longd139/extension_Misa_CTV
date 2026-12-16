// content/injected.js - Injected into Page Context (MAIN world)
// Intercepts:
// 1. CustomerReceipt/getdebit (existing CTV invoice viewer)
// 2. SAInvoice/save-sync POST on cobedenim.mshopkeeper.vn/salecloud/uploadg1/SAInvoice/save-sync (Giao 1 phần auto-capture)

(function () {
  'use strict';

  if (window.__CTV_INJECTOR_LOADED__) return;
  window.__CTV_INJECTOR_LOADED__ = true;

  const SAVE_SYNC_PATH = '/salecloud/uploadg1/SAInvoice/save-sync';
  const CUSTOMER_BY_ID_PATH_SUFFIX = '/api/v1/Customer/get-list-by-customerid';
  const ALLOWED_HOSTS = new Set(['cobedenim.mshopkeeper.vn', 'localhost', '127.0.0.1']);
  let reqSeq = 0;

  // Observe non-secret account metadata from the POS's own requests. Never bridge auth/cookies.
  let latestSessionContext = null;
  const sessionHeaders = new Set(['companycode', 'x-misa-branchid', 'x-misa-userid', 'x-misa-username']);
  function readSessionHeaders(headers) {
    const selected = {};
    function take(value, key) {
      const name = String(key).toLowerCase();
      if (sessionHeaders.has(name) && typeof value === 'string' && value.length <= 256) selected[name] = value;
    }
    if (!headers) return selected;
    if (Array.isArray(headers)) headers.forEach((pair) => { if (Array.isArray(pair)) take(pair[1], pair[0]); });
    else if (typeof headers.forEach === 'function') headers.forEach(take);
    else Object.entries(headers).forEach(([key, value]) => take(value, key));
    return selected;
  }
  function observeSessionContext(rawUrl, headers) {
    try {
      const url = new URL(rawUrl, window.location.origin);
      if (url.origin !== window.location.origin || !ALLOWED_HOSTS.has(url.hostname) ||
          !url.pathname.startsWith('/salecloud/')) return;
      const h = readSessionHeaders(headers);
      if (!h['x-misa-branchid'] || !h['x-misa-userid']) return;
      const companyCode = url.hostname.split('.')[0];
      if (h.companycode && h.companycode !== companyCode) return;
      const group = url.pathname.match(/\/(?:backend|upload|apisync)g([12])\//i);
      latestSessionContext = { companyCode, branchId: h['x-misa-branchid'],
        userId: h['x-misa-userid'], userName: h['x-misa-username'] || '',
        backend: group ? 'backendg' + group[1] : '' };
      window.postMessage({ type: '__CTV_SESSION_CONTEXT__', payload: latestSessionContext }, window.location.origin);
    } catch (_) {}
  }
  window.addEventListener('message', (event) => {
    if (event.source === window && event.origin === window.location.origin && event.data &&
        event.data.type === '__CTV_REQUEST_SESSION_CONTEXT__' && latestSessionContext) {
      window.postMessage({ type: '__CTV_SESSION_CONTEXT__', payload: latestSessionContext }, window.location.origin);
    }
  });

  function nextRequestId() {
    reqSeq += 1;
    return `ss_${Date.now()}_${reqSeq}_${Math.random().toString(36).slice(2, 7)}`;
  }

  function broadcastInvoices(data) {
    try {
      if (data && data.Success && Array.isArray(data.Data)) {
        const mapped = data.Data
          .filter(item => item && item.RefNo && item.RefID)
          .map(item => ({
            RefID: item.RefID,
            RefNo: String(item.RefNo).trim(),
            RefDate: item.RefDate || '',
            SaRemainAmount: item.SaRemainAmount || 0
          }));

        if (mapped.length > 0) {
          window.postMessage({
            type: '__CTV_DEBIT_INVOICES__',
            invoices: mapped
          }, '*');
        }
      }
    } catch (err) {
      console.warn('[CTV Extension Injector] Broadcast error:', err);
    }
  }

  function extractUrlString(urlInput) {
    if (typeof urlInput === 'string') return urlInput;
    if (typeof URL !== 'undefined' && urlInput instanceof URL) return urlInput.href;
    if (urlInput && typeof urlInput === 'object') {
      return urlInput.url || urlInput.href || '';
    }
    return '';
  }

  function isSaveSyncTarget(urlInput, method) {
    try {
      const m = String(method || 'GET').toUpperCase();
      if (m !== 'POST') return false;
      const rawUrl = extractUrlString(urlInput);
      if (!rawUrl || !rawUrl.includes('SAInvoice/save-sync')) return false;
      const parsed = new URL(rawUrl, window.location.origin);
      if (!ALLOWED_HOSTS.has(parsed.hostname.toLowerCase())) return false;
      return parsed.pathname === SAVE_SYNC_PATH;
    } catch (e) {
      return false;
    }
  }

  function isCustomerByIdTarget(urlInput, method) {
    try {
      const m = String(method || 'GET').toUpperCase();
      if (m !== 'GET') return false;
      const rawUrl = extractUrlString(urlInput);
      if (!rawUrl || !rawUrl.includes('Customer/get-list-by-customerid')) return false;
      const parsed = new URL(rawUrl, window.location.origin);
      if (!ALLOWED_HOSTS.has(parsed.hostname.toLowerCase())) return false;
      return parsed.pathname.endsWith(CUSTOMER_BY_ID_PATH_SUFFIX);
    } catch (e) {
      return false;
    }
  }

  function broadcastCustomerObserved(urlInput, data) {
    try {
      if (!data || data.Code !== 200 || !data.Success || !data.Data || typeof data.Data !== 'object') return;
      const d = data.Data;
      if (!d.CustomerID) return;
      const rawUrl = extractUrlString(urlInput);
      const parsed = new URL(rawUrl, window.location.origin);
      const branchId = parsed.searchParams.get('BranchID') || '';
      const targetOrigin = window.location.origin && window.location.origin !== 'null' ? window.location.origin : '*';
      window.postMessage({
        type: '__PD_POS_CUSTOMER_OBSERVED__',
        payload: {
          customerId: String(d.CustomerID).trim(),
          name: d.CustomerName !== undefined && d.CustomerName !== null ? String(d.CustomerName).trim() : '',
          tel: d.CustomerTel !== undefined && d.CustomerTel !== null ? String(d.CustomerTel).trim() : '',
          address: d.Address !== undefined && d.Address !== null ? String(d.Address).trim() : '',
          branchId: String(branchId).trim()
        }
      }, targetOrigin);
    } catch (e) {}
  }

  function parseSaveSyncBodyMinimal(rawText) {
    try {
      if (!rawText || typeof rawText !== 'string') {
        return { parseFailed: true };
      }
      const bodyObj = JSON.parse(rawText);
      if (!bodyObj || typeof bodyObj !== 'object' || typeof bodyObj.UploadData !== 'string') {
        return { parseFailed: true };
      }
      const uploadArr = JSON.parse(bodyObj.UploadData);
      if (!Array.isArray(uploadArr)) {
        return { parseFailed: true };
      }
      const invoices = uploadArr.map(inv => {
        const hasDetails = Array.isArray(inv && inv.SAInvoiceDetails) && inv.SAInvoiceDetails.length > 0;
        const isCancelCombo =
          !hasDetails &&
          inv &&
          inv.PaymentStatus === 4 &&
          inv.IsChangePaymentStatus === true &&
          inv.FunctionInvoice === 6;

        const operationKind = isCancelCombo
          ? 'cancel_request'
          : (hasDetails ? 'create_or_upsert' : 'unknown');

        const base = {
          refId: inv && inv.RefID ? String(inv.RefID).trim() : '',
          branchId: inv && inv.BranchID ? String(inv.BranchID).trim() : (bodyObj.BranchID ? String(bodyObj.BranchID).trim() : ''),
          editMode: inv && inv.EditMode !== undefined ? inv.EditMode : null,
          refType: inv && inv.RefType !== undefined ? inv.RefType : null,
          operationKind
        };

        if (operationKind === 'cancel_request') {
          base.paymentStatus = inv.PaymentStatus;
          base.isChangePaymentStatus = inv.IsChangePaymentStatus;
          base.functionInvoice = inv.FunctionInvoice;
          base.cancelDate = inv.CancelDate ? String(inv.CancelDate) : '';
          base.cancelReason = inv.CancelReson ? String(inv.CancelReson) : '';
          base.details = [];
        } else {
          base.details = hasDetails
            ? inv.SAInvoiceDetails.map(d => ({
                refDetailId: d && d.RefDetailID ? String(d.RefDetailID).trim() : '',
                skuCode: d && d.SKUCode ? String(d.SKUCode).trim() : '',
                inventoryItemId: d && d.InventoryItemID ? String(d.InventoryItemID).trim() : '',
                quantity: d && d.Quantity !== undefined ? Number(d.Quantity) : 0,
                color: d && d.Color ? String(d.Color) : '',
                size: d && d.Size ? String(d.Size) : '',
                sortOrder: d && d.SortOrder !== undefined ? Number(d.SortOrder) : 0
              }))
            : [];
        }
        return base;
      });

      return {
        parseFailed: false,
        companyCode: bodyObj.CompanyCode ? String(bodyObj.CompanyCode).trim() : '',
        branchId: bodyObj.BranchID ? String(bodyObj.BranchID).trim() : '',
        isBatch: invoices.length > 1,
        invoices
      };
    } catch (e) {
      return { parseFailed: true };
    }
  }

  function parseSaveSyncResponseMinimal(rawText, jsonObj) {
    try {
      const obj = jsonObj !== undefined ? jsonObj : JSON.parse(rawText);
      if (!obj || typeof obj !== 'object') {
        return { isMalformedJson: true };
      }
      return {
        isMalformedJson: false,
        Code: obj.Code,
        Success: obj.Success,
        ErrorMessage: obj.ErrorMessage || obj.message || '',
        Data: obj.Data && typeof obj.Data === 'object'
          ? { RefNo: obj.Data.RefNo !== undefined ? String(obj.Data.RefNo).trim() : '' }
          : null
      };
    } catch (e) {
      return { isMalformedJson: true };
    }
  }

  function postSaveSyncMessage(type, payload) {
    try {
      const targetOrigin = window.location.origin && window.location.origin !== 'null' ? window.location.origin : '*';
      window.postMessage({ type, payload }, targetOrigin);
    } catch (e) {}
  }

  async function readFetchBodyText(input, init) {
    if (init && init.body !== undefined && init.body !== null) {
      if (typeof init.body === 'string') return init.body;
      if (typeof URLSearchParams !== 'undefined' && init.body instanceof URLSearchParams) return init.body.toString();
      if (typeof Blob !== 'undefined' && init.body instanceof Blob) return await init.body.text();
      return null;
    }
    if (typeof Request !== 'undefined' && input instanceof Request) {
      try {
        return await input.clone().text();
      } catch (e) {
        return null;
      }
    }
    return null;
  }

  // 1. Intercept Fetch
  const originalFetch = window.fetch;
  if (typeof originalFetch === 'function') {
    window.fetch = async function (...args) {
      const input = args[0];
      const init = args[1];
      const url = extractUrlString(input);
      const method = (init && init.method) || (input && input.method) || 'GET';
      observeSessionContext(url, init && init.headers !== undefined ? init.headers : input && input.headers);
      const isSaveSync = isSaveSyncTarget(url, method);

      let requestId = null;
      if (isSaveSync) {
        requestId = nextRequestId();
        try {
          const rawBody = await readFetchBodyText(input, init);
          const parsedReq = parseSaveSyncBodyMinimal(rawBody);
          postSaveSyncMessage('__PD_SAVE_SYNC_REQUEST__', {
            requestId,
            ...parsedReq
          });
        } catch (e) {
          postSaveSyncMessage('__PD_SAVE_SYNC_REQUEST__', {
            requestId,
            parseFailed: true
          });
        }
      }

      let response;
      try {
        response = await originalFetch.apply(this, args);
      } catch (networkErr) {
        if (isSaveSync && requestId) {
          postSaveSyncMessage('__PD_SAVE_SYNC_RESPONSE__', {
            requestId,
            networkError: true,
            errorMessage: networkErr && networkErr.message ? networkErr.message : 'Network error'
          });
        }
        throw networkErr;
      }

      try {
        if (url && url.includes('CustomerReceipt/getdebit')) {
          const clone = response.clone();
          clone.json().then(broadcastInvoices).catch(() => {});
        } else if (isCustomerByIdTarget(url, method)) {
          const clone = response.clone();
          clone.json().then((d) => broadcastCustomerObserved(url, d)).catch(() => {});
        } else if (isSaveSync && requestId) {
          const clone = response.clone();
          const httpStatus = response.status;
          const httpOk = response.ok;
          clone.text().then((txt) => {
            const respMin = parseSaveSyncResponseMinimal(txt);
            postSaveSyncMessage('__PD_SAVE_SYNC_RESPONSE__', {
              requestId,
              httpStatus,
              httpOk,
              ...respMin
            });
          }).catch(() => {
            postSaveSyncMessage('__PD_SAVE_SYNC_RESPONSE__', {
              requestId,
              httpStatus,
              httpOk,
              isMalformedJson: true
            });
          });
        }
      } catch (e) {}

      return response;
    };
  }

  // 2. Intercept XMLHttpRequest
  const origOpen = XMLHttpRequest.prototype.open;
  const origSend = XMLHttpRequest.prototype.send;
  const origSetHeader = XMLHttpRequest.prototype.setRequestHeader;
  if (typeof origSetHeader === 'function') {
    XMLHttpRequest.prototype.setRequestHeader = function (name, value) {
      const result = origSetHeader.apply(this, arguments);
      const key = String(name).toLowerCase();
      if (sessionHeaders.has(key)) {
        this._ctvSessionHeaders = this._ctvSessionHeaders || {};
        this._ctvSessionHeaders[key] = String(value);
      }
      return result;
    };
  }

  XMLHttpRequest.prototype.open = function (method, url) {
    this._ctvSessionHeaders = {};
    this._ctvRequestMethod = method;
    this._ctvRequestUrl = url;
    return origOpen.apply(this, arguments);
  };

  function attachSaveSyncXhrListeners(xhr) {
    if (xhr._pdListenersAttached) return;
    xhr._pdListenersAttached = true;

    xhr.addEventListener('load', function () {
      const ctx = xhr._pdActiveCtx;
      if (!ctx) return;
      xhr._pdActiveCtx = null;
      try {
        const httpStatus = xhr.status;
        const httpOk = httpStatus >= 200 && httpStatus < 300;
        let respMin;
        if (xhr.responseType === 'json') {
          respMin = parseSaveSyncResponseMinimal(null, xhr.response);
        } else if (xhr.responseType === '' || xhr.responseType === 'text') {
          respMin = parseSaveSyncResponseMinimal(xhr.responseText);
        } else {
          respMin = { isMalformedJson: true };
        }
        postSaveSyncMessage('__PD_SAVE_SYNC_RESPONSE__', {
          requestId: ctx.requestId,
          httpStatus,
          httpOk,
          ...respMin
        });
      } catch (e) {
        postSaveSyncMessage('__PD_SAVE_SYNC_RESPONSE__', {
          requestId: ctx.requestId,
          httpStatus: xhr.status || 0,
          httpOk: false,
          isMalformedJson: true
        });
      }
    });

    function onXhrFail() {
      const ctx = xhr._pdActiveCtx;
      if (!ctx) return;
      xhr._pdActiveCtx = null;
      postSaveSyncMessage('__PD_SAVE_SYNC_RESPONSE__', {
        requestId: ctx.requestId,
        networkError: true,
        errorMessage: 'XHR network/abort/timeout error'
      });
    }

    xhr.addEventListener('error', onXhrFail);
    xhr.addEventListener('abort', onXhrFail);
    xhr.addEventListener('timeout', onXhrFail);
  }

  XMLHttpRequest.prototype.send = function (body) {
    observeSessionContext(extractUrlString(this._ctvRequestUrl), this._ctvSessionHeaders);
    if (((this._ctvRequestUrl && this._ctvRequestUrl.includes('CustomerReceipt/getdebit')) || isCustomerByIdTarget(this._ctvRequestUrl, this._ctvRequestMethod)) && !this._ctvDebitListenerAttached) {
      this._ctvDebitListenerAttached = true;
      this.addEventListener('load', function () {
        try {
          if (this._ctvRequestUrl && this._ctvRequestUrl.includes('CustomerReceipt/getdebit')) {
            if (this.responseType === '' || this.responseType === 'text') {
              const data = JSON.parse(this.responseText);
              broadcastInvoices(data);
            }
          } else if (isCustomerByIdTarget(this._ctvRequestUrl, this._ctvRequestMethod)) {
            const data = this.responseType === 'json' ? this.response : JSON.parse(this.responseText);
            broadcastCustomerObserved(this._ctvRequestUrl, data);
          }
        } catch (e) {}
      });
    }

    if (isSaveSyncTarget(this._ctvRequestUrl, this._ctvRequestMethod)) {
      const requestId = nextRequestId();
      this._pdActiveCtx = { requestId };
      attachSaveSyncXhrListeners(this);
      const parsedReq = typeof body === 'string' ? parseSaveSyncBodyMinimal(body) : { parseFailed: true };
      postSaveSyncMessage('__PD_SAVE_SYNC_REQUEST__', {
        requestId,
        ...parsedReq
      });
    } else {
      this._pdActiveCtx = null;
    }

    return origSend.apply(this, arguments);
  };

  console.log('[CTV Extension Injector] Active on page context.');
})();
