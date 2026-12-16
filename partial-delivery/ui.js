// partial-delivery/ui.js
// UI components for "Giao 1 phần" (Partial Delivery)
// Works in Browser (window.PartialDeliveryUI) and can be tested in Node/JSDOM.

(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    const Domain = require('./domain.js');
    const MisaEdit = require('./misa-edit.js');
    module.exports = factory(Domain, MisaEdit);
  } else {
    root.PartialDeliveryUI = factory(root.PartialDeliveryDomain, root.PartialDeliveryMisaEdit);
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (Domain, MisaEdit) {
  'use strict';

  function formatAge(isoStr, nowMs) {
    if (!isoStr) return '';
    const t = new Date(isoStr).getTime();
    if (!Number.isFinite(t)) return '';
    const diffMs = Math.max(0, (nowMs || Date.now()) - t);
    const mins = Math.floor(diffMs / 60000);
    if (mins < 60) return `${mins} phút trước`;
    const hours = Math.floor(mins / 60);
    if (hours < 24) return `${hours} giờ trước`;
    const days = Math.floor(hours / 24);
    return `${days} ngày trước`;
  }

  function formatDateShort(isoStr) {
    if (!isoStr) return '';
    const d = new Date(isoStr);
    if (Number.isNaN(d.getTime())) return String(isoStr);
    try {
      const parts = new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Asia/Ho_Chi_Minh',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false
      }).formatToParts(d);
      const get = (t) => (parts.find((p) => p.type === t) || {}).value || '';
      return `${get('day')}/${get('month')}/${get('year')} ${get('hour')}:${get('minute')}`;
    } catch (e) {
      const pad = (n) => String(n).padStart(2, '0');
      return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
    }
  }

  function showToast(message, type, action) {
    if (typeof document === 'undefined' || !document.body) return;
    const existing = document.querySelector('.ctv-pos-toast') || document.getElementById('pd-toast-el');
    if (existing) existing.remove();

    const mappedType = type === 'warn' ? 'warning' : (type || 'success');
    let icon = '✅';
    if (mappedType === 'warning') icon = '⚠️';
    else if (mappedType === 'error') icon = '❌';
    else if (mappedType === 'info') icon = 'ℹ️';

    const el = document.createElement('div');
    el.id = 'pd-toast-el';
    el.className = `ctv-pos-toast toast-${mappedType} pd-toast-top`;
    const iconSpan = document.createElement('span');
    iconSpan.style.cssText = 'font-size:16px;line-height:1;';
    iconSpan.textContent = icon;
    const textDiv = document.createElement('div');
    textDiv.style.cssText = 'font-size:13.5px;font-weight:700;';
    textDiv.textContent = String(message || '');
    el.appendChild(iconSpan);
    el.appendChild(textDiv);
    if (action && action.label && typeof action.onClick === 'function') {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'pd-btn pd-btn-sm pd-toast-action-btn';
      btn.style.cssText = 'margin-left:8px;padding:3px 8px;font-size:12px;';
      btn.textContent = String(action.label);
      btn.addEventListener('click', () => {
        if (el.parentNode) el.remove();
        action.onClick();
      });
      el.appendChild(btn);
    }
    document.body.appendChild(el);

    setTimeout(() => {
      el.style.transition = 'opacity 0.3s ease, transform 0.3s ease';
      el.style.opacity = '0';
      el.style.transform = 'translateY(-10px)';
      setTimeout(() => {
        if (el.parentNode) el.remove();
      }, 300);
    }, 3800);
  }

  function createController(deps) {
    const {
      api,
      getActor,
      getTenant,
      onOpenInvoiceSearch,
      onFetchInvoicesByDate,
      onGetInvoiceDetail,
      onEnqueueInvoiceMetadata,
      onInvalidateInvoiceCache,
      onShowInvoiceDetail,
      autoCaptureVerified
    } = deps;

    function getVnDateStr(offsetDays) {
      const nowMs = Date.now();
      let today = '';
      try {
        const parts = new Intl.DateTimeFormat('en-CA', {
          timeZone: 'Asia/Ho_Chi_Minh',
          year: 'numeric',
          month: '2-digit',
          day: '2-digit'
        }).formatToParts(new Date(nowMs));
        const get = (t) => (parts.find((p) => p.type === t) || {}).value || '';
        if (get('year') && get('month') && get('day')) {
          today = `${get('year')}-${get('month')}-${get('day')}`;
        }
      } catch (e) {}
      if (!today) {
        const vn = new Date(nowMs + 7 * 3600 * 1000);
        const pad = (n) => String(n).padStart(2, '0');
        today = `${vn.getUTCFullYear()}-${pad(vn.getUTCMonth() + 1)}-${pad(vn.getUTCDate())}`;
      }
      if (!offsetDays) return today;
      const [y, m, d] = today.split('-').map(Number);
      const shifted = new Date(Date.UTC(y, m - 1, d + offsetDays));
      const pad = (n) => String(n).padStart(2, '0');
      return `${shifted.getUTCFullYear()}-${pad(shifted.getUTCMonth() + 1)}-${pad(shifted.getUTCDate())}`;
    }

    let currentView = 'list'; // 'list' | 'detail' | 'batch_receive' | 'handover_batch' | 'add_invoice' | 'backup'
    let currentFilter = Domain.FILTER_KEYS.AWAITING_HANDOVER;
    let searchQuery = '';
    let dateFrom = '';
    let dateTo = '';
    let selectedRecordKey = null;
    let selectedHandoverKeys = new Set();
    let handoverSnapshotKeys = null;
    let handoverSubmitting = false;
    let cachedRecords = [];
    let cachedHandoverBatches = [];
    let cachedPendingIntents = [];
    let modalRoot = null;
    let lastBatchOpId = null;
    let lastHandoverOpId = null;

    // State for "Thêm hóa đơn vào Giao SG" date picker
    let addDateStr = getVnDateStr(0);
    let addDateMode = 'today'; // 'today' | 'yesterday' | 'custom'
    let addDatePage = 1;
    let addDateItems = [];
    let addDateTotal = 0;
    let addDateLoading = false;
    let addDateError = '';
    let addDateReqSeq = 0;
    let addDateAbort = null;
    let addDateLoadedKey = '';
    const addAddingRefIds = new Set();
    let addMetaByRefId = new Map();
    let addDetailReqSeq = 0;
    let addLoadingDetailRefId = null;

    function getVersionLabel() {
      try {
        if (deps && typeof deps.getExtensionVersion === 'function') {
          const custom = String(deps.getExtensionVersion() || '').trim();
          if (custom) return custom.startsWith('v') ? custom : `v${custom}`;
        }
        if (typeof chrome !== 'undefined' && chrome.runtime && typeof chrome.runtime.getManifest === 'function') {
          const m = chrome.runtime.getManifest();
          const v = m && m.version ? String(m.version).trim() : '';
          if (v) return `v${v}`;
        }
      } catch (e) {}
      return 'Demo';
    }

    function getSafeActor() {
      const a = getActor ? getActor() : null;
      if (a && a.name && a.name.trim()) return a;
      const inputEl = modalRoot ? modalRoot.querySelector('#pd-actor-name-input') : null;
      const typed = inputEl ? inputEl.value.trim() : '';
      return {
        name: typed || 'Nhân viên',
        userId: a && a.userId ? a.userId : '',
        source: typed ? 'manual_input' : (a && a.source ? a.source : 'manual_input')
      };
    }

    async function refreshData() {
      const tenant = getTenant();
      cachedRecords = await api.listRecords(tenant);
      cachedHandoverBatches = typeof api.listHandoverBatches === 'function'
        ? await api.listHandoverBatches(tenant).catch(() => [])
        : [];
      cachedPendingIntents = await api.getPendingIntents(tenant);
    }

    function openModal(initialView, initialFilter) {
      if (typeof document === 'undefined') return;
      if (initialView) currentView = initialView;
      if (initialFilter !== undefined) {
        currentFilter = Domain.normalizeFilterKey(initialFilter);
      } else {
        currentFilter = Domain.normalizeFilterKey(currentFilter);
      }
      if (!modalRoot) {
        modalRoot = document.createElement('div');
        modalRoot.id = 'pd-modal-root';
        modalRoot.className = 'pd-overlay';
        modalRoot.addEventListener('click', (e) => {
          if (e.target === modalRoot) closeModal();
        });
        document.body.appendChild(modalRoot);
      }
      refreshData().then(render).catch((err) => {
        showToast(err.message || 'Không thể tải dữ liệu Giao 1 phần', 'error');
      });
    }

    function closeModal() {
      if (modalRoot && modalRoot.parentNode) {
        modalRoot.parentNode.removeChild(modalRoot);
      }
      modalRoot = null;
    }

    function renderRecordBadges(record) {
      const s = Domain.computeRecordSummary(record);
      if (s.isCancelled) {
        return `<span class="pd-badge pd-badge-warn">Đã hủy</span>`;
      }
      const parts = [];
      if (s.isCancelPending) parts.push(`<span class="pd-badge pd-badge-unresolved">Đang xác minh hủy</span>`);
      if (s.isNotDispatchedArchived) parts.push(`<span class="pd-badge pd-badge-done">Chưa giao (ở shop)</span>`);
      if (!s.isCompleted) {
        if (s.handoverStatus === Domain.HANDOVER_STATUS.WAITING) {
          parts.push(`<span class="pd-badge pd-badge-unresolved">Chờ bàn giao</span>`);
        } else if (s.handoverStatus === Domain.HANDOVER_STATUS.HANDED_OVER) {
          parts.push(`<span class="pd-badge pd-badge-return">Đã bàn giao / Đang giao</span>`);
        } else {
          parts.push(`<span class="pd-badge" style="background:#f1f5f9;color:#475569;">Chưa xác định bàn giao</span>`);
        }
      }
      if (s.isActualPartial || (record.shippingConfig && record.shippingConfig.allowPartialDelivery === true)) {
        parts.push(`<span class="pd-badge pd-badge-partial">Giao 1 phần</span>`);
      }
      if (s.hasUnresolved) parts.push(`<span class="pd-badge pd-badge-unresolved">Chưa báo KQ (${s.totalUnresolvedQty})</span>`);
      if (s.hasAwaitingReturn) parts.push(`<span class="pd-badge pd-badge-return">Chờ trả (${s.totalOutstandingReturnQty})</span>`);
      if (s.isCompleted && !s.isNotDispatchedArchived) parts.push(`<span class="pd-badge pd-badge-done">Hoàn tất</span>`);
      if (record.shippingConfig && !Domain.isRecipientComplete(record.shippingConfig.recipient)) {
        parts.push(`<span class="pd-badge pd-badge-unresolved">Thiếu thông tin người nhận</span>`);
      }
      if (record.needsReconciliation) parts.push(`<span class="pd-badge pd-badge-warn">Cần đối chiếu</span>`);
      return parts.join('');
    }

    function filterRecords(records) {
      return records.filter((r) => {
        if (currentFilter !== 'all' && !Domain.matchesFilter(r, currentFilter)) {
          return false;
        }
        if (searchQuery) {
          const q = searchQuery.toLowerCase();
          const sc = r.shippingConfig || {};
          const sender = sc.sender || {};
          const rec = sc.recipient || {};
          const matchHeader =
            String(r.refNo || '').toLowerCase().includes(q) ||
            String(r.customerName || '').toLowerCase().includes(q) ||
            String(r.refId || '').toLowerCase().includes(q) ||
            String(sender.name || '').toLowerCase().includes(q) ||
            String(sender.tel || '').toLowerCase().includes(q) ||
            String(rec.name || '').toLowerCase().includes(q) ||
            String(rec.tel || '').toLowerCase().includes(q);
          const matchSku = (r.lines || []).some(
            (l) =>
              String(l.skuCode || '').toLowerCase().includes(q) ||
              String(l.itemName || '').toLowerCase().includes(q)
          );
          if (!matchHeader && !matchSku) return false;
        }
        if (dateFrom) {
          const rDate = String(r.refDate || r.createdAt || '').slice(0, 10);
          if (rDate && rDate < dateFrom) return false;
        }
        if (dateTo) {
          const rDate = String(r.refDate || r.createdAt || '').slice(0, 10);
          if (rDate && rDate > dateTo) return false;
        }
        return true;
      });
    }

    function render() {
      if (!modalRoot) return;
      const esc = Domain.escapeHtml;
      const counts = Domain.computeFilterCounts(cachedRecords);
      const actor = getActor ? getActor() : { name: '', source: 'manual_input' };
      const failedIntents = cachedPendingIntents.filter(
        (i) =>
          i.status === 'MISA_SUCCEEDED_SAVE_FAILED' ||
          i.status === 'MISA_SUCCEEDED_AWAITING_DETAIL' ||
          i.status === 'MISA_CANCELLED_SAVE_FAILED' ||
          i.status === 'MISA_UNCERTAIN_RESULT' ||
          i.status === 'IN_FLIGHT_SAVE_SYNC'
      );

      let bodyHtml = '';

      if (failedIntents.length > 0) {
        bodyHtml += failedIntents
          .map(
            (fi) => {
              let title = '';
              let hint = 'Không bấm thanh toán lại.';
              if (fi.status === 'MISA_CANCELLED_SAVE_FAILED') {
                title = `MISA đã hủy hóa đơn (${esc(fi.refId)}), chưa cập nhật được theo dõi:`;
                hint = 'Không cần hủy lại.';
              } else if (fi.status === 'MISA_UNCERTAIN_RESULT' || fi.status === 'IN_FLIGHT_SAVE_SYNC') {
                title = `Chưa rõ kết quả hóa đơn (${esc(fi.refId)}) từ MISA:`;
                hint = 'Bấm Kiểm tra & khôi phục trước khi thanh toán lại.';
              } else if (fi.status === 'MISA_SUCCEEDED_AWAITING_DETAIL') {
                title = `Hóa đơn ${esc(fi.refNo || fi.refId)} đã thành công, đang chờ tải chi tiết từ MISA:`;
              } else {
                title = `Hóa đơn ${esc(fi.refNo || fi.refId)} đã thành công, chưa lưu được theo dõi:`;
              }
              return `
          <div class="pd-banner pd-banner-error">
            <div>
              <b>${title}</b>
              ${esc(fi.error || '')}. ${hint}
            </div>
            <button class="pd-btn pd-btn-primary pd-btn-sm pd-retry-intent-btn" data-intent-id="${esc(fi.intentId)}" data-ref-id="${esc(fi.refId)}" data-status="${esc(fi.status)}" data-reason="${esc(fi.cancelReason || '')}">
              ${fi.status === 'MISA_UNCERTAIN_RESULT' || fi.status === 'IN_FLIGHT_SAVE_SYNC' ? 'Kiểm tra & khôi phục' : 'Thử lưu lại'}
            </button>
          </div>`;
            }
          )
          .join('');
      }

      if (!autoCaptureVerified) {
        bodyHtml += `
          <div class="pd-banner pd-banner-info">
            <span>Auto-capture thanh toán POS đang ở trạng thái <b>chưa xác minh API</b>. Dùng nút <b>+ Thêm từ hóa đơn</b> để đưa hóa đơn vào theo dõi bằng mã/RefID.</span>
          </div>`;
      }

      if (currentView === 'list') {
        bodyHtml += renderListView(counts);
      } else if (currentView === 'detail') {
        bodyHtml += renderDetailView();
      } else if (currentView === 'batch_receive') {
        bodyHtml += renderBatchReceiveView();
      } else if (currentView === 'handover_batch') {
        bodyHtml += renderHandoverBatchView();
      } else if (currentView === 'add_invoice') {
        bodyHtml += renderAddInvoiceView();
      } else if (currentView === 'backup') {
        bodyHtml += renderBackupView();
      }

      modalRoot.innerHTML = `
        <div class="pd-modal" role="dialog" aria-label="Quản lý Giao SG">
          <div class="pd-header">
            <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
              <h2 class="pd-header-title">Giao SG · ${esc(getVersionLabel())} — ${counts.awaiting_handover.records} chờ bàn giao · ${counts.in_delivery.records} đang giao</h2>
              <span class="pd-local-notice" title="Chỉ lưu trên trình duyệt/máy này; chưa đồng bộ nhiều máy và không phải nhật ký chống sửa phía server.">
                Dữ liệu trên máy này
              </span>
            </div>
            <div class="pd-header-actions">
              <label style="font-size:12px;display:flex;align-items:center;gap:4px;white-space:nowrap;">
                Người thao tác:
                <input id="pd-actor-name-input" class="pd-input" style="width:110px;color:#0f172a;" value="${esc(actor.name || '')}" placeholder="Nhập tên..." />
              </label>
              <button class="pd-btn pd-btn-primary" id="pd-nav-add">+ Thêm từ hóa đơn</button>
              <button class="pd-btn pd-btn-success" id="pd-nav-batch">Nhận hàng nhiều đơn</button>
              <button class="pd-btn" id="pd-nav-backup">Sao lưu / CSV</button>
              <button type="button" class="pd-close-x" id="pd-nav-close" aria-label="Đóng" title="Đóng">×</button>
            </div>
          </div>
          <div class="pd-body">${bodyHtml}</div>
        </div>
      `;

      bindModalEvents();
    }

    function renderListView(counts) {
      const esc = Domain.escapeHtml;
      currentFilter = Domain.normalizeFilterKey(currentFilter);
      const statusBase = currentFilter === 'all'
        ? cachedRecords
        : cachedRecords.filter((r) => Domain.matchesFilter(r, currentFilter));
      const filtered = filterRecords(cachedRecords);
      const isAwaitingTab = currentFilter === Domain.FILTER_KEYS.AWAITING_HANDOVER;
      const isInDeliveryTab = currentFilter === Domain.FILTER_KEYS.IN_DELIVERY;
      const shiftState = Domain.evaluateDeliveryShiftState({
        records: cachedRecords,
        batches: cachedHandoverBatches,
        tenant: getTenant()
      });
      const visibleKeySet = new Set(filtered.map((r) => r.recordKey));
      if (isAwaitingTab) {
        for (const k of Array.from(selectedHandoverKeys)) {
          if (!visibleKeySet.has(k)) selectedHandoverKeys.delete(k);
        }
      }
      const allVisibleSelected = isAwaitingTab && filtered.length > 0 && filtered.every((r) => selectedHandoverKeys.has(r.recordKey));

      const tabs = [
        { key: Domain.FILTER_KEYS.AWAITING_HANDOVER, label: `Chờ bàn giao (${counts.awaiting_handover.records} đơn)` },
        { key: Domain.FILTER_KEYS.IN_DELIVERY, label: `Đang giao (${counts.in_delivery.records} đơn)` },
        { key: Domain.FILTER_KEYS.AWAITING_RETURN, label: `Chờ trả hàng (${counts.awaiting_return.records} đơn · ${counts.awaiting_return.items} món)` },
        { key: Domain.FILTER_KEYS.DELIVERY_SUMMARY, label: 'Tổng đơn giao' },
        { key: Domain.FILTER_KEYS.CANCELLED, label: `Đã hủy (${counts.cancelled.records} đơn)` },
        { key: Domain.FILTER_KEYS.COMPLETED, label: `Hoàn tất (${counts.completed.records} đơn)` },
        { key: 'all', label: `Tất cả (${cachedRecords.length} đơn)` }
      ];

      if (currentFilter === Domain.FILTER_KEYS.DELIVERY_SUMMARY) {
        const searchMatched = searchQuery
          ? cachedRecords.filter((r) => {
              const q = searchQuery.toLowerCase();
              const sc = r.shippingConfig || {};
              const sender = sc.sender || {};
              const rec = sc.recipient || {};
              return (
                String(r.refNo || '').toLowerCase().includes(q) ||
                String(r.customerName || '').toLowerCase().includes(q) ||
                String(sender.name || '').toLowerCase().includes(q) ||
                String(rec.name || '').toLowerCase().includes(q) ||
                String(rec.tel || '').toLowerCase().includes(q) ||
                (r.lines || []).some((l) => String(l.skuCode || '').toLowerCase().includes(q) || String(l.itemName || '').toLowerCase().includes(q))
              );
            })
          : cachedRecords;

        const summary = Domain.computeDeliverySummary({
          records: searchMatched,
          batches: cachedHandoverBatches,
          dateFrom,
          dateTo
        });

        const summaryRowsHtml = summary.rows.length === 0
          ? `<tr><td colspan="3" style="text-align:center;color:#64748b;padding:36px 16px;font-size:13px;">Chưa có đơn nào được bàn giao trong khoảng ngày đã chọn.</td></tr>`
          : summary.rows
              .map((row) => {
                const notes = [];
                if (row.missingCodCount > 0) notes.push(`Thiếu COD: ${row.missingCodCount} đơn`);
                if (row.fallbackCodCount > 0) notes.push(`COD hiện tại (chưa có snapshot): ${row.fallbackCodCount} đơn`);
                return `
                  <tr>
                    <td><b>${esc(row.dateLabel)}</b></td>
                    <td class="pd-num"><b>${row.orderCount} đơn</b></td>
                    <td class="pd-num">
                      <b>${esc(Domain.formatVndInput(row.knownCodSum))} đ</b>
                      ${notes.length > 0 ? `<div style="font-size:11px;color:#b45309;">${esc(notes.join(' · '))}</div>` : ''}
                    </td>
                  </tr>`;
              })
              .join('');

        const summaryFooter = summary.rows.length === 0
          ? ''
          : `<tfoot>
              <tr>
                <td>Tổng cộng (${summary.rows.length} ngày)</td>
                <td class="pd-num"><b>${summary.totalOrders} đơn</b></td>
                <td class="pd-num">
                  <b>${esc(Domain.formatVndInput(summary.totalKnownCod))} đ</b>
                  ${summary.totalMissingCod > 0 ? `<div style="font-size:11px;color:#b45309;">Có ${summary.totalMissingCod} đơn thiếu COD (không giả 0)</div>` : ''}
                </td>
              </tr>
            </tfoot>`;

        return `
          <div class="pd-filters">
            ${tabs
              .map((t) => `<button class="pd-filter-tab ${currentFilter === t.key ? 'active' : ''}" data-filter="${esc(t.key)}">${esc(t.label)}</button>`)
              .join('')}
          </div>
          <div class="pd-toolbar">
            <input id="pd-search-input" class="pd-input" style="flex:1;min-width:220px;" value="${esc(searchQuery)}" placeholder="Lọc theo mã HĐ, CTV, người nhận, SĐT, SKU..." />
            <label style="font-size:12px;color:#475569;display:inline-flex;align-items:center;gap:6px;">Từ ngày bàn giao <input id="pd-date-from" type="date" class="pd-input" value="${esc(dateFrom)}" /></label>
            <label style="font-size:12px;color:#475569;display:inline-flex;align-items:center;gap:6px;">Đến ngày bàn giao <input id="pd-date-to" type="date" class="pd-input" value="${esc(dateTo)}" /></label>
            <button id="pd-clear-filters" class="pd-btn">Xóa lọc</button>
          </div>
          <div style="font-size:12px;color:#475569;margin-bottom:8px;">
            Theo ngày bàn giao · Tổng COD (không phải doanh thu/tiền đã thực thu) · Không gồm đơn đã hủy · Dữ liệu trên máy này
            ${searchQuery ? ` · Đang lọc từ <b>${searchMatched.length}</b> hồ sơ khớp` : ''}
            ${summary.missingHandoverDateCount > 0 ? ` · <span style="color:#b45309;">Có ${summary.missingHandoverDateCount} đơn thiếu ngày bàn giao</span>` : ''}
          </div>
          <table class="pd-table">
            <thead>
              <tr>
                <th>Ngày giao</th>
                <th class="pd-num">Tổng số đơn</th>
                <th class="pd-num">Tổng tiền (COD)</th>
              </tr>
            </thead>
            <tbody>${summaryRowsHtml}</tbody>
            ${summaryFooter}
          </table>
        `;
      }

      const rowsHtml =
        filtered.length === 0
          ? `<tr><td colspan="7" style="text-align:center;color:#64748b;padding:36px 16px;font-size:13px;">Không có hồ sơ nào phù hợp bộ lọc.</td></tr>`
          : filtered
              .map((r) => {
                const sc = r.shippingConfig || null;
                const senderName = sc && sc.sender && sc.sender.name
                  ? sc.sender.name
                  : (r.customerName || '—');
                const senderSub = sc && sc.sender && sc.sender.tel
                  ? sc.sender.tel
                  : (r.customerName ? 'CTV theo hóa đơn' : '');

                const rec = sc && sc.recipient ? sc.recipient : null;
                let recNameDisplay = 'Chưa bổ sung';
                if (!sc) recNameDisplay = 'Chưa có thông tin người nhận';
                else if (rec && rec.name) recNameDisplay = rec.name;
                const recTelDisplay = rec && rec.tel ? String(rec.tel) : '—';

                let priceHtml = '';
                if (sc && sc.totalCod !== null && sc.totalCod !== undefined) {
                  const codStr = `${Domain.formatVndInput(sc.totalCod)} đ`;
                  const gStr = sc.goodsCod !== null && sc.goodsCod !== undefined ? Domain.formatVndInput(sc.goodsCod) : '0';
                  const sStr = sc.shippingFee !== null && sc.shippingFee !== undefined ? Domain.formatVndInput(sc.shippingFee) : '0';
                  const subLine = sc.separateShippingFee > 0
                    ? `COD (Hàng ${gStr}đ) · Ship riêng ${Domain.formatVndInput(sc.separateShippingFee)}đ`
                    : (sc.payer === 'sender_shop' ? `COD (Shop chịu ship ${sStr}đ)` : `COD (Hàng ${gStr} + Ship ${sStr})`);
                  const misaPriceLine = r.latestMisaSnapshot && r.latestMisaSnapshot.totalAmount !== undefined
                    ? `<div style="font-size:11px;color:#475569;">Giá HĐ MISA: ${esc(Domain.formatVndInput(r.latestMisaSnapshot.totalAmount))} đ</div>`
                    : '';
                  priceHtml = `<b>${esc(codStr)}</b><div style="font-size:11px;color:#64748b;">${esc(subLine)}</div>${misaPriceLine}`;
                } else {
                  const invAmt = Number(r.totalAmount || 0);
                  const codNote = sc ? 'Giá HĐ · Chưa khai báo COD' : 'Giá HĐ';
                  priceHtml = `<b>${esc(Domain.formatVndInput(invAmt) || '0')} đ</b><div style="font-size:11px;color:#64748b;">${codNote}</div>`;
                }

                return `
                  <tr>
                    <td>
                      <div style="display:flex;align-items:flex-start;gap:8px;">
                        ${
                          isAwaitingTab
                            ? `<input type="checkbox" class="pd-list-handover-check" data-key="${esc(r.recordKey)}" ${selectedHandoverKeys.has(r.recordKey) ? 'checked' : ''} title="Chọn bàn giao shipper" style="margin-top:3px;cursor:pointer;" />`
                            : ''
                        }
                        <div>
                          <b>${esc(r.refNo)}</b>
                          <div style="font-size:11px;color:#64748b;">${esc(formatDateShort(r.refDate || r.createdAt))} · ${esc(formatAge(r.createdAt))}</div>
                        </div>
                      </div>
                    </td>
                    <td>
                      <div>${esc(senderName)}</div>
                      ${senderSub ? `<div style="font-size:11px;color:#64748b;">${esc(senderSub)}</div>` : ''}
                    </td>
                    <td>
                      <div>${esc(recNameDisplay)}</div>
                      ${rec && (rec.fullAddress || rec.address) ? `<div style="font-size:11px;color:#64748b;max-width:200px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="${esc(rec.fullAddress || rec.address)}">${esc(rec.fullAddress || rec.address)}</div>` : ''}
                    </td>
                    <td style="font-variant-numeric:tabular-nums;">${esc(recTelDisplay)}</td>
                    <td class="pd-num">${priceHtml}</td>
                    <td>${renderRecordBadges(r)}</td>
                    <td>
                      <div style="display:flex;gap:4px;flex-wrap:wrap;align-items:center;">
                        <button class="pd-btn pd-btn-primary pd-btn-sm pd-open-detail-btn" data-key="${esc(r.recordKey)}">Chi tiết</button>
                        ${
                          Domain.getMisaStatus(r) !== Domain.MISA_STATUS.CANCELLED
                            ? `<button class="pd-btn pd-btn-sm pd-open-edit-rec-btn" data-key="${esc(r.recordKey)}">${r.shippingConfig ? 'Sửa giao SG' : 'Bổ sung giao SG'}</button>`
                            : ''
                        }
                      </div>
                    </td>
                  </tr>`;
              })
              .join('');

      const filterInfo = (searchQuery || dateFrom || dateTo)
        ? `<span style="font-size:12px;color:#475569;">Hiển thị <b>${filtered.length}/${statusBase.length}</b> đơn</span>`
        : '';

      let totalCodSum = 0;
      let totalGoodsCodSum = 0;
      let totalShipFeeSum = 0;
      let totalSeparateShipSum = 0;
      let totalLegacyInvoiceSum = 0;
      let codCount = 0;
      let legacyCount = 0;

      for (const r of filtered) {
        const sc = r.shippingConfig || null;
        if (sc && sc.totalCod !== null && sc.totalCod !== undefined) {
          codCount += 1;
          totalCodSum += Number(sc.totalCod) || 0;
          totalGoodsCodSum += Number(sc.goodsCod) || 0;
          totalShipFeeSum += Number(sc.shippingFee) || 0;
          totalSeparateShipSum += Number(sc.separateShippingFee) || 0;
        } else {
          legacyCount += 1;
          totalLegacyInvoiceSum += Number(r.totalAmount) || 0;
        }
      }

      const tfootHtml = filtered.length === 0
        ? ''
        : `<tfoot>
            <tr>
              <td colspan="4">Tổng cộng (${filtered.length} đơn đang hiển thị)</td>
              <td class="pd-num">
                ${
                  codCount > 0
                    ? `<div><b>${esc(Domain.formatVndInput(totalCodSum))} đ</b></div>
                       <div style="font-size:11px;font-weight:500;color:#64748b;">Tổng COD (Hàng ${esc(Domain.formatVndInput(totalGoodsCodSum))} + Ship ${esc(Domain.formatVndInput(totalShipFeeSum))})${totalSeparateShipSum > 0 ? ` · Ship riêng ${esc(Domain.formatVndInput(totalSeparateShipSum))}đ` : ''}</div>`
                    : ''
                }
                ${
                  legacyCount > 0
                    ? `<div style="font-size:11px;font-weight:600;color:#475569;">${codCount > 0 ? '+ ' : ''}${esc(Domain.formatVndInput(totalLegacyInvoiceSum))} đ (Giá HĐ)</div>`
                    : ''
                }
              </td>
              <td colspan="2"></td>
            </tr>
          </tfoot>`;

      const openShiftBannerHtml = shiftState.hasBlockingShift && !isInDeliveryTab
        ? `<div class="pd-banner pd-banner-warn" style="margin-bottom:10px;display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;">
            <span><b>Ca giao trước chưa hoàn thành.</b> Vui lòng xác nhận kết quả và hoàn thành ca trước khi bàn giao ca mới. (${esc(shiftState.blockingReason)})</span>
            <button type="button" class="pd-btn pd-btn-sm pd-btn-primary" id="pd-view-open-shift-btn">Xem ca đang giao</button>
          </div>`
        : '';

      const inDeliveryShiftCardsHtml = isInDeliveryTab && shiftState.hasBlockingShift
        ? [
            ...shiftState.openShifts.map((sh) => {
              const missingLinks = (sh.unresolvedRecords || [])
                .map((ur) => `<button type="button" class="pd-btn pd-btn-sm pd-shift-open-detail-btn" data-key="${esc(ur.recordKey)}">${esc(ur.refNo)}</button>`)
                .join(' ');
              return `
                <div class="pd-card" style="margin-bottom:10px;border-left:4px solid ${sh.canClose ? '#16a34a' : '#f59e0b'};background:${sh.canClose ? '#f0fdf4' : '#fffbeb'};">
                  <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;flex-wrap:wrap;">
                    <div>
                      <div style="font-size:13px;font-weight:700;color:#0f172a;">
                        Ca giao đang mở: <code>${esc(sh.batchId)}</code>
                        ${sh.isLegacyInferred ? '<span class="pd-badge pd-badge-unresolved" style="margin-left:6px;">Ca cũ</span>' : ''}
                        ${sh.canClose ? '<span class="pd-badge pd-badge-done" style="margin-left:6px;">Đủ kết quả · Chờ đóng ca</span>' : `<span class="pd-badge pd-badge-warn" style="margin-left:6px;">Còn ${sh.unresolvedCount} đơn chưa báo KQ</span>`}
                      </div>
                      <div style="font-size:12px;color:#334155;margin-top:4px;">
                        Bàn giao lúc: <b>${esc(formatDateShort(sh.handedOverAt))}</b> · Tổng đơn hiệu lực: <b>${sh.recordCount}</b> · Đã báo KQ: <b>${sh.resolvedCount}</b> · Chưa báo KQ: <b>${sh.unresolvedCount}</b>${sh.cancelledCount > 0 ? ` · Đã hủy: ${sh.cancelledCount}` : ''}
                      </div>
                      ${
                        sh.unresolvedCount > 0
                          ? `<div style="margin-top:6px;font-size:12px;color:#92400e;display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                              <span>Đơn cần cập nhật kết quả:</span> ${missingLinks || '<span>Kiểm tra các đơn trong ca</span>'}
                            </div>`
                          : `<div style="margin-top:6px;font-size:12px;color:#166534;">Đã báo đủ kết quả tất cả đơn còn hiệu lực. Bấm <b>Xác nhận hoàn thành ca</b> để mở khóa bàn giao ca mới.</div>`
                      }
                    </div>
                    <div>
                      <button type="button" class="pd-btn ${sh.canClose ? 'pd-btn-success' : ''} pd-close-shift-btn" data-batch-id="${esc(sh.batchId)}" ${sh.canClose ? '' : 'disabled title="Cần báo đủ kết quả các đơn trong ca trước khi hoàn thành ca"'}>Xác nhận hoàn thành ca</button>
                    </div>
                  </div>
                </div>`;
            }),
            shiftState.orphanUnresolvedRecords.length > 0
              ? `<div class="pd-card" style="margin-bottom:10px;border-left:4px solid #dc2626;background:#fef2f2;">
                  <div style="font-size:13px;font-weight:700;color:#991b1b;">Ca cũ cần hoàn tất (${shiftState.orphanUnresolvedRecords.length} đơn đang giao chưa gắn đợt)</div>
                  <div style="font-size:12px;color:#7f1d1d;margin-top:4px;display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                    <span>Vui lòng mở Chi tiết từng đơn để báo đủ kết quả trước khi bàn giao ca mới:</span>
                    ${shiftState.orphanUnresolvedRecords.map((ur) => `<button type="button" class="pd-btn pd-btn-sm pd-shift-open-detail-btn" data-key="${esc(ur.recordKey)}">${esc(ur.refNo)}</button>`).join(' ')}
                  </div>
                </div>`
              : ''
          ].join('')
        : '';

      return `
        <div class="pd-filters">
          ${tabs
            .map(
              (t) =>
                `<button class="pd-filter-tab ${currentFilter === t.key ? 'active' : ''}" data-filter="${esc(t.key)}">${esc(t.label)}</button>`
            )
            .join('')}
        </div>
        ${openShiftBannerHtml}
        ${inDeliveryShiftCardsHtml}
        <div class="pd-toolbar">
          <input id="pd-search-input" class="pd-input" style="flex:1;min-width:220px;" value="${esc(searchQuery)}" placeholder="Tìm mã HĐ, CTV, người nhận, SĐT, SKU..." />
          <label style="font-size:12px;color:#475569;display:inline-flex;align-items:center;gap:6px;">Từ ngày <input id="pd-date-from" type="date" class="pd-input" value="${esc(dateFrom)}" /></label>
          <label style="font-size:12px;color:#475569;display:inline-flex;align-items:center;gap:6px;">Đến ngày <input id="pd-date-to" type="date" class="pd-input" value="${esc(dateTo)}" /></label>
          <button id="pd-clear-filters" class="pd-btn">Xóa lọc</button>
          ${filterInfo}
        </div>
        <table class="pd-table">
          <thead>
            <tr>
              <th>
                <div style="display:inline-flex;align-items:center;gap:6px;">
                  ${
                    isAwaitingTab && filtered.length > 0
                      ? `<input type="checkbox" id="pd-list-handover-select-all" ${allVisibleSelected ? 'checked' : ''} title="Chọn tất cả đang hiển thị" style="cursor:pointer;" />`
                      : ''
                  }
                  <span>Số HĐ</span>
                </div>
              </th>
              <th>CTV (người gửi)</th>
              <th>Khách hàng</th>
              <th>SĐT</th>
              <th class="pd-num">Giá</th>
              <th>Trạng thái</th>
              <th>Thao tác</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
          ${tfootHtml}
        </table>
        ${
          currentFilter !== Domain.FILTER_KEYS.CANCELLED
            ? `<div style="display:flex;justify-content:flex-end;align-items:center;gap:10px;margin-top:12px;flex-wrap:wrap;">
                ${shiftState.hasBlockingShift ? `<span style="font-size:12px;color:#b45309;">Đang khóa bàn giao ca mới vì ca trước chưa hoàn thành.</span>` : ''}
                <button class="pd-btn pd-btn-warning" id="pd-nav-handover" ${shiftState.hasBlockingShift ? `disabled title="${esc(shiftState.blockingReason)}"` : ''}>Bàn giao shipper (${isAwaitingTab ? selectedHandoverKeys.size : counts.awaiting_handover.records})</button>
              </div>`
            : ''
        }
      `;
    }

    function renderProductTitleHtml(itemName, skuCode, extraBadgesHtml) {
      const esc = Domain.escapeHtml;
      const cleanName = itemName ? String(itemName).trim() : '';
      const cleanSku = skuCode ? String(skuCode).trim() : '';
      const title = cleanName || cleanSku || '—';
      const showSubSku = Boolean(cleanName && cleanSku && cleanName !== cleanSku);
      return `
        <div><b>${esc(title)}</b>${extraBadgesHtml || ''}</div>
        ${showSubSku ? `<div style="font-size:11px;color:#64748b;">${esc(cleanSku)}</div>` : ''}
      `;
    }

    function renderDetailView() {
      const esc = Domain.escapeHtml;
      const r = cachedRecords.find((x) => x.recordKey === selectedRecordKey);
      if (!r) {
        return `<p>Không tìm thấy hồ sơ.</p><button class="pd-btn" id="pd-back-list">Quay lại</button>`;
      }

      const isCancelledTerminal = Domain.getMisaStatus(r) === Domain.MISA_STATUS.CANCELLED;
      const canMarkAllAccepted = !isCancelledTerminal && r.lines.every((l) => l.receivedQty === 0 && l.restockedQty === 0);

      const linesHtml = r.lines
        .map((l) => {
          const d = Domain.computeLineDerived(l);
          const hasMisaDiff = l.misaQty !== undefined && l.misaQty !== null && l.misaQty !== l.sentQty;
          const badge = l.removedFromMisa ? ' <span class="pd-badge pd-badge-warn">Không còn trên hóa đơn</span>' : '';
          return `
            <tr data-line-id="${esc(l.lineId)}">
              <td>${renderProductTitleHtml(l.itemName, l.skuCode || l.lineId, badge)}</td>
              <td class="pd-num">
                <b>${l.sentQty}</b>
                ${hasMisaDiff ? `<div style="font-size:11px;color:#b45309;">SL MISA: ${l.misaQty} (${l.misaQty - l.sentQty > 0 ? `+${l.misaQty - l.sentQty}` : (l.misaQty - l.sentQty)})</div>` : ''}
              </td>
              <td class="pd-num">
                ${
                  isCancelledTerminal
                    ? l.acceptedQty
                    : `<input type="number" min="0" max="${l.sentQty}" class="pd-input pd-input-qty pd-inp-accepted" data-line-id="${esc(l.lineId)}" value="${l.acceptedQty}" />`
                }
              </td>
              <td class="pd-num">
                ${
                  isCancelledTerminal
                    ? l.returnExpectedQty
                    : `<input type="number" min="0" max="${l.sentQty}" class="pd-input pd-input-qty pd-inp-return-exp" data-line-id="${esc(l.lineId)}" value="${l.returnExpectedQty}" />`
                }
              </td>
              <td class="pd-num">${d.unresolvedQty}</td>
              <td class="pd-num">${l.receivedQty}</td>
              <td class="pd-num">${d.outstandingReturnQty}</td>
              <td>
                ${isCancelledTerminal ? '—' : `<button class="pd-btn pd-btn-sm pd-btn-adjust-open" data-line-id="${esc(l.lineId)}">Sửa sai</button>`}
              </td>
            </tr>`;
        })
        .join('');

      return `
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
          <button class="pd-btn" id="pd-back-list">← Danh sách</button>
          <div>${renderRecordBadges(r)}</div>
        </div>

        ${
          isCancelledTerminal
            ? `<div class="pd-banner pd-banner-info"><span>Hóa đơn đã hủy trên MISA (chỉ xem lịch sử).</span></div>`
            : ''
        }
        ${
          !isCancelledTerminal && r.needsReconciliation
            ? `<div class="pd-banner pd-banner-error"><span><b>Cảnh báo đối chiếu:</b> ${esc(r.reconciliationReason)}</span></div>`
            : ''
        }

        <div class="pd-card">
          <div><b>Hóa đơn:</b> ${esc(r.refNo)} | <b>Ngày:</b> ${esc(formatDateShort(r.refDate || r.createdAt))} | <b>CTV:</b> ${esc((r.shippingConfig && r.shippingConfig.sender && r.shippingConfig.sender.name) || r.customerName || '—')} | <b>Revision:</b> v${r.revision}</div>
          ${
            r.shippingConfig
              ? `<div style="margin-top:6px;font-size:12px;color:#334155;">
                  <b>Người nhận:</b> ${
                    r.shippingConfig.recipient
                      ? `${esc(r.shippingConfig.recipient.name || 'Chưa có tên')} (${esc(r.shippingConfig.recipient.tel || '—')}) — ${esc(r.shippingConfig.recipient.fullAddress || r.shippingConfig.recipient.address || 'Chưa có địa chỉ')}`
                      : '<i>Chưa bổ sung</i>'
                  } |
                  <b>COD:</b> ${r.shippingConfig.totalCod !== null && r.shippingConfig.totalCod !== undefined ? `${Domain.formatVndInput(r.shippingConfig.totalCod)} đ` : 'Chưa khai báo COD'}${r.shippingConfig.separateShippingFee ? ` (+ ship riêng ${Domain.formatVndInput(r.shippingConfig.separateShippingFee)} đ)` : ''} |
                  <b>Giao 1 phần (cấu hình):</b> ${r.shippingConfig.allowPartialDelivery ? 'Có' : 'Không'}
                  ${
                    (r.shippingConfig.expectedReturnQty !== null && r.shippingConfig.expectedReturnQty !== undefined) || r.shippingConfig.expectedReturnItemText
                      ? ` · <b>Dự kiến hoàn:</b> ${
                          r.shippingConfig.expectedReturnQty !== null && r.shippingConfig.expectedReturnQty !== undefined
                            ? `${r.shippingConfig.expectedReturnQty} món`
                            : ''
                        }${
                          r.shippingConfig.expectedReturnQty !== null && r.shippingConfig.expectedReturnQty !== undefined && r.shippingConfig.expectedReturnItemText
                            ? ' — '
                            : ''
                        }${esc(r.shippingConfig.expectedReturnItemText || '')}`
                      : ''
                  }
                  ${isCancelledTerminal ? '' : `<button type="button" class="pd-btn pd-btn-sm" id="pd-detail-edit-rec-btn" style="margin-left:8px;">Sửa giao SG</button>`}
                </div>`
              : `<div style="margin-top:6px;font-size:12px;color:#64748b;">Chưa có thông tin giao SG. ${isCancelledTerminal ? '' : `<button type="button" class="pd-btn pd-btn-sm" id="pd-detail-edit-rec-btn" style="margin-left:8px;">Bổ sung giao SG</button>`}</div>`
          }
          <div style="margin-top:6px;font-size:12px;color:#334155;">
            <b>Bàn giao shipper:</b> ${
              Domain.getHandoverStatus(r) === Domain.HANDOVER_STATUS.HANDED_OVER
                ? `Đã bàn giao lúc ${esc(formatDateShort(r.handedOverAt))} (Đợt: <code>${esc(r.handoverBatchId || '')}</code> · Người giao: ${esc((r.handoverActor && r.handoverActor.name) || '—')})
                   ${isCancelledTerminal ? '' : `<button type="button" class="pd-btn pd-btn-sm" id="pd-undo-handover-btn" style="margin-left:8px;">Hoàn tác bàn giao</button>`}`
                : (Domain.getHandoverStatus(r) === Domain.HANDOVER_STATUS.WAITING ? 'Chờ bàn giao' : 'Chưa xác định bàn giao')
            }
          </div>
        </div>
        <div id="pd-undo-handover-panel" class="pd-card" style="display:none;"></div>
        <div id="pd-edit-rec-panel" class="pd-card" style="display:none;"></div>
        <div id="pd-misa-refresh-status" style="display:none;margin-bottom:12px;"></div>

        ${
          r.latestMisaSnapshot && Array.isArray(r.latestMisaSnapshot.lines)
            ? (() => {
                const diff = Domain.computeMisaSnapshotDiff(r.lines, r.latestMisaSnapshot.lines);
                const isHanded = Domain.getHandoverStatus(r) === Domain.HANDOVER_STATUS.HANDED_OVER;
                const exRes = r.shopExchangeResolution || null;
                const diffBadges = [];
                if (diff.addedLines.length > 0) diffBadges.push(`+${diff.addedLines.length} món mới trên MISA`);
                if (diff.removedLines.length > 0) diffBadges.push(`-${diff.removedLines.length} món đã bỏ khỏi HĐ`);
                if (diff.qtyChangedLines.length > 0) diffBadges.push(`${diff.qtyChangedLines.length} dòng đổi SL`);
                const diffSummaryHtml = diff.hasDiff
                  ? `<div style="margin-bottom:8px;padding:8px 10px;border-radius:7px;background:#fffbeb;border:1px solid #fde68a;font-size:12px;color:#92400e;">
                      <b>Chênh lệch so với lúc bàn giao (${esc(diffBadges.join(' · '))}):</b>
                      <ul style="margin:4px 0 0 18px;padding:0;">
                        ${diff.removedLines.map((rl) => `<li>Bỏ khỏi MISA: <b>${esc(rl.itemName || rl.skuCode)}</b> (${esc(rl.skuCode || rl.lineId)}) — SL bàn giao: ${rl.sentQty}</li>`).join('')}
                        ${diff.addedLines.map((al) => `<li>Món mới trên MISA: <b>${esc(al.itemName || al.skuCode)}</b> (${esc(al.skuCode || al.lineId)}) — SL: ${al.quantity}</li>`).join('')}
                        ${diff.qtyChangedLines.map((ql) => `<li>Đổi SL: <b>${esc(ql.orig.itemName || ql.orig.skuCode)}</b> (${esc(ql.orig.skuCode || ql.orig.lineId)}): ${ql.origQty} → <b>${ql.snapQty}</b></li>`).join('')}
                      </ul>
                      ${
                        exRes && exRes.resolvedByShop
                          ? `<div style="margin-top:6px;color:#166534;"><b>✓ Đã ghi nhận: Shop tự xử lý đổi hàng</b> (${esc((exRes.actor && exRes.actor.name) || '—')} · ${esc(formatDateShort(exRes.timestamp))})${exRes.note ? ` — ${esc(exRes.note)}` : ''}</div>`
                          : (isHanded && !isCancelledTerminal
                              ? `<div style="margin-top:6px;display:flex;gap:6px;align-items:center;flex-wrap:wrap;">
                                  <input id="pd-shop-exchange-note" class="pd-input" style="flex:1;min-width:200px;height:28px;font-size:12px;" placeholder="Ghi chú đổi hàng (tùy chọn, VD: Shop tự đổi size L)..." />
                                  <button type="button" id="pd-mark-shop-exchange-btn" class="pd-btn pd-btn-sm pd-btn-primary">Ghi nhận shop tự xử lý đổi hàng</button>
                                </div>`
                              : '')
                      }
                    </div>`
                  : '';

                return `
                  <div class="pd-card" id="pd-misa-snapshot-card" style="border-left:4px solid #2563eb;">
                    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px;">
                      <h4 style="margin:0;">Sản phẩm hiện tại trên MISA (${esc(r.latestMisaSnapshot.refNo || r.refNo)})</h4>
                      <span style="font-size:12px;color:#475569;">Giá HĐ: <b>${esc(Domain.formatVndInput(r.latestMisaSnapshot.totalAmount))} đ</b> · Cập nhật lúc ${esc(formatDateShort(r.latestMisaSnapshot.syncedAt))}</span>
                    </div>
                    ${diffSummaryHtml}
                    <table class="pd-table">
                      <thead>
                        <tr>
                          <th>SKU / Tên hàng</th>
                          <th class="pd-num">Đơn giá</th>
                          <th class="pd-num">SL trên MISA</th>
                          <th class="pd-num">Thành tiền</th>
                        </tr>
                      </thead>
                      <tbody>
                        ${r.latestMisaSnapshot.lines
                          .map((ml) => `<tr>
                            <td>${renderProductTitleHtml(ml.itemName, ml.skuCode, ml.isAddedAfterHandover ? ' <span class="pd-badge pd-badge-done">Món mới trên MISA</span>' : '')}</td>
                            <td class="pd-num">${esc(Domain.formatVndInput(ml.unitPrice))} đ</td>
                            <td class="pd-num"><b>${ml.quantity}</b></td>
                            <td class="pd-num">${esc(Domain.formatVndInput(ml.totalAmount))} đ</td>
                          </tr>`)
                          .join('')}
                      </tbody>
                    </table>
                  </div>`;
              })()
            : ''
        }

        <div class="pd-card">
          <h4 style="margin:0 0 8px 0;">${Domain.getHandoverStatus(r) === Domain.HANDOVER_STATUS.HANDED_OVER ? 'Hàng đã bàn giao shipper / Đối soát' : 'Hàng trong đơn / Đối soát'}</h4>
          <table class="pd-table" style="margin-bottom:4px;">
            <thead>
              <tr>
                <th>Sản phẩm / SKU đầy đủ</th>
                <th class="pd-num">Gửi</th>
                <th class="pd-num">Khách nhận</th>
                <th class="pd-num">Cần trả</th>
                <th class="pd-num">Chờ KQ</th>
                <th class="pd-num">Đã về</th>
                <th class="pd-num">Còn thiếu</th>
                <th>Sửa sai</th>
              </tr>
            </thead>
            <tbody>${linesHtml}</tbody>
          </table>
        </div>

        ${
          !isCancelledTerminal
            ? `
        ${
          r.shippingConfig && r.shippingConfig.allowPartialDelivery === false
            ? `<div style="margin-bottom:8px;">
                <input id="pd-outcome-exception-reason" class="pd-input" style="width:100%;" placeholder="Đơn ban đầu không chọn Giao 1 phần: nếu phát sinh trả hàng, nhập lý do ngoại lệ (tối thiểu 1 ký tự)..." />
              </div>`
            : ''
        }
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:14px;">
          ${
            !isCancelledTerminal
              ? `<button class="pd-btn pd-btn-success" id="pd-mark-all-accepted-btn" ${canMarkAllAccepted ? '' : 'disabled title="Không thể dùng vì đã có hàng nhận về/nhập kho"'}>Khách nhận toàn bộ</button>
                 <button class="pd-btn pd-btn-primary" id="pd-save-outcome-btn">Báo hoàn</button>`
              : ''
          }
          <button class="pd-btn" id="pd-misa-refresh-btn">Cập nhật từ MISA</button>
          ${!isCancelledTerminal ? `<button class="pd-btn pd-btn-danger" id="pd-cancel-giao-sg-btn">Hủy Giao SG</button>` : ''}
        </div>`
            : `<div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:14px;"><button class="pd-btn" id="pd-misa-refresh-btn">Cập nhật từ MISA</button></div>`
        }

        <div id="pd-cancel-giao-sg-panel" class="pd-card" style="display:none;"></div>
        <div id="pd-manual-cancel-panel" class="pd-card" style="display:none;"></div>
        <div id="pd-adjust-panel" class="pd-card" style="display:none;"></div>

        <div class="pd-card">
          <h4 style="margin:0 0 8px 0;">Lịch sử thao tác</h4>
          <div id="pd-history-container">Đang tải lịch sử...</div>
        </div>
      `;
    }

    function renderHandoverBatchView() {
      const esc = Domain.escapeHtml;
      const snapshotSet = Array.isArray(handoverSnapshotKeys) ? new Set(handoverSnapshotKeys) : null;
      const waitingRecords = cachedRecords.filter((r) => {
        if (!Domain.matchesFilter(r, Domain.FILTER_KEYS.AWAITING_HANDOVER)) return false;
        if (snapshotSet && !snapshotSet.has(r.recordKey)) return false;
        return true;
      });
      const allPreselected = waitingRecords.length > 0 && waitingRecords.every((r) => selectedHandoverKeys.has(r.recordKey));

      const rowsHtml =
        waitingRecords.length === 0
          ? `<tr><td colspan="6" style="text-align:center;color:#64748b;padding:24px;">Không có đơn nào đang chờ bàn giao.</td></tr>`
          : waitingRecords
              .map((r) => {
                const sc = r.shippingConfig || null;
                const s = Domain.computeRecordSummary(r);
                const hasCod = Boolean(sc && sc.totalCod !== null && sc.totalCod !== undefined);
                const recName = sc && sc.recipient && sc.recipient.name ? sc.recipient.name : 'Chưa bổ sung';
                const checkedAttr = selectedHandoverKeys.has(r.recordKey) ? 'checked' : '';
                return `
                  <tr>
                    <td><input type="checkbox" class="pd-handover-check" data-key="${esc(r.recordKey)}" data-rev="${r.revision}" data-refno="${esc(r.refNo)}" data-items="${s.totalSentQty}" data-cod="${hasCod ? sc.totalCod : ''}" ${checkedAttr} /></td>
                    <td><b>${esc(r.refNo)}</b><div style="font-size:11px;color:#64748b;">${esc(formatDateShort(r.createdAt))}</div></td>
                    <td>${esc((sc && sc.sender && sc.sender.name) || r.customerName || '—')}</td>
                    <td>${esc(recName)}</td>
                    <td class="pd-num">${s.totalSentQty}</td>
                    <td class="pd-num">${hasCod ? `${esc(Domain.formatVndInput(sc.totalCod))} đ` : '<span style="color:#b45309;">Chưa có COD</span>'}</td>
                  </tr>`;
              })
              .join('');

      const shiftState = Domain.evaluateDeliveryShiftState({
        records: cachedRecords,
        batches: cachedHandoverBatches,
        tenant: getTenant()
      });

      return `
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;flex-wrap:wrap;gap:8px;">
          <button class="pd-btn" id="pd-back-list">← Danh sách</button>
          <span style="font-size:12px;color:#475569;">Chỉ chọn trong <b>${waitingRecords.length}</b> đơn Chờ bàn giao đang hiển thị.</span>
        </div>
        ${
          shiftState.hasBlockingShift
            ? `<div class="pd-banner pd-banner-warn" style="margin-bottom:10px;display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;">
                <span>${esc(shiftState.blockingReason)}</span>
                <button type="button" class="pd-btn pd-btn-sm pd-btn-primary" id="pd-handover-view-open-shift-btn">Xem ca đang giao</button>
              </div>`
            : ''
        }
        <table class="pd-table" style="margin-bottom:12px;">
          <thead>
            <tr>
              <th><input type="checkbox" id="pd-handover-select-all" title="Chọn tất cả đang hiển thị" ${allPreselected ? 'checked' : ''} /></th>
              <th>Số HĐ</th>
              <th>CTV (người gửi)</th>
              <th>Khách hàng</th>
              <th class="pd-num">SL món</th>
              <th class="pd-num">COD</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
        <div id="pd-handover-summary" class="pd-card" style="background:#f8fafc;font-size:12.5px;">
          Chưa chọn đơn nào để bàn giao.
        </div>
        <div style="display:flex;justify-content:flex-end;gap:8px;">
          <button class="pd-btn pd-btn-primary" id="pd-handover-confirm-btn" disabled>Xác nhận shipper đã nhận</button>
        </div>
      `;
    }

    function renderBatchReceiveView() {
      const esc = Domain.escapeHtml;
      const awaitingRecords = cachedRecords.filter((r) => Domain.matchesFilter(r, Domain.FILTER_KEYS.AWAITING_RETURN));

      const rows = [];
      for (const r of awaitingRecords) {
        for (const l of r.lines) {
          const d = Domain.computeLineDerived(l);
          if (d.outstandingReturnQty > 0) {
            rows.push({ record: r, line: l, outstanding: d.outstandingReturnQty });
          }
        }
      }

      const rowsHtml =
        rows.length === 0
          ? `<tr><td colspan="6" style="text-align:center;color:#64748b;padding:20px;">Không có dòng nào đang chờ trả hàng.</td></tr>`
          : rows
              .map(
                ({ record, line, outstanding }) => `
            <tr>
              <td><input type="checkbox" class="pd-batch-check" data-key="${esc(record.recordKey)}" data-line-id="${esc(line.lineId)}" /></td>
              <td><b>${esc(record.refNo)}</b> (${esc(record.customerName || 'Khách lẻ')})</td>
              <td>${renderProductTitleHtml(line.itemName, line.skuCode)}</td>
              <td class="pd-num">${line.returnExpectedQty}</td>
              <td class="pd-num"><b>${outstanding}</b></td>
              <td class="pd-num">
                <input type="number" min="0" max="${outstanding}" value="0"
                  class="pd-input pd-input-qty pd-batch-qty"
                  data-key="${esc(record.recordKey)}"
                  data-rev="${record.revision}"
                  data-line-id="${esc(line.lineId)}" />
              </td>
            </tr>`
              )
              .join('');

      return `
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
          <button class="pd-btn" id="pd-back-list">← Danh sách</button>
          <b>Nhận hàng nhiều đơn (mặc định 0, không tự điền hết)</b>
        </div>
        <table class="pd-table" style="margin-bottom:12px;">
          <thead>
            <tr>
              <th>Chọn</th>
              <th>Hóa đơn</th>
              <th>SKU / Sản phẩm</th>
              <th class="pd-num">Cần trả</th>
              <th class="pd-num">Còn thiếu</th>
              <th class="pd-num">Thực nhận lần này</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
        <div style="display:flex;gap:10px;align-items:center;">
          <input id="pd-batch-note" class="pd-input" style="flex:1;" placeholder="Ghi chú nhận hàng (VD: Shipper trả chiều nay)..." />
          <button class="pd-btn pd-btn-success" id="pd-batch-submit-btn">Xác nhận nhận hàng</button>
        </div>
        <div id="pd-batch-result" style="margin-top:10px;"></div>
      `;
    }

    function formatDateVi(dateStr) {
      const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateStr || ''));
      return m ? `${m[3]}/${m[2]}/${m[1]}` : String(dateStr || '');
    }

    function isRecordTracked(refId) {
      const tenant = getTenant ? getTenant() : null;
      return cachedRecords.some((r) => {
        if (!r || r.refId !== refId) return false;
        if (tenant && (r.companyCode !== tenant.companyCode || r.branchId !== tenant.branchId)) return false;
        return true;
      });
    }

    function formatCustomerCellHtml(item, meta) {
      const esc = Domain.escapeHtml;
      if (item && item.customerName !== null && item.customerName !== undefined) {
        if (!item.customerName) return '<span style="color:#64748b;">Khách lẻ</span>';
        return `<div><b>${esc(item.customerName)}</b></div>${item.customerTel ? `<div style="font-size:11px;color:#64748b;font-variant-numeric:tabular-nums;">${esc(item.customerTel)}</div>` : ''}`;
      }
      if (meta && meta.status === 'loaded') {
        if (!meta.customerName) return '<span style="color:#64748b;">Khách lẻ</span>';
        return `<div><b>${esc(meta.customerName)}</b></div>${meta.customerTel ? `<div style="font-size:11px;color:#64748b;font-variant-numeric:tabular-nums;">${esc(meta.customerTel)}</div>` : ''}`;
      }
      if (meta && meta.status === 'error') {
        return '<span style="color:#b45309;font-size:12px;">Chưa tải được</span>';
      }
      return '<span style="color:#64748b;font-size:12px;">Đang tải…</span>';
    }

    function renderAddInvoiceView() {
      const esc = Domain.escapeHtml;
      const todayStr = getVnDateStr(0);
      const yestStr = getVnDateStr(-1);
      addDateMode = addDateStr === todayStr ? 'today' : (addDateStr === yestStr ? 'yesterday' : 'custom');

      const listBodyHtml = addDateLoading && addDateItems.length === 0
        ? `<tr><td colspan="6" style="text-align:center;color:#64748b;padding:24px;">Đang tải danh sách hóa đơn ngày ${esc(formatDateVi(addDateStr))}...</td></tr>`
        : (addDateError && addDateItems.length === 0
            ? `<tr><td colspan="6" style="text-align:center;color:#dc2626;padding:20px;">
                <div style="margin-bottom:8px;">${esc(addDateError)}</div>
                <button type="button" id="pd-add-retry-btn" class="pd-btn pd-btn-sm">Thử lại</button>
              </td></tr>`
            : (addDateItems.length === 0
                ? `<tr><td colspan="6" style="text-align:center;color:#64748b;padding:24px;">Không có hóa đơn nào trong ngày ${esc(formatDateVi(addDateStr))}.</td></tr>`
                : addDateItems
                    .map((item) => {
                      const tracked = isRecordTracked(item.refId);
                      const isAdding = addAddingRefIds.has(item.refId);
                      const isLoadingDetail = addLoadingDetailRefId === item.refId;
                      const meta = addMetaByRefId.get(item.refId);
                      const statusHtml = item.isCancelled
                        ? `<span class="pd-badge pd-badge-warn">Đã hủy</span>`
                        : (item.paymentStatusDisplay ? `<span class="pd-badge pd-badge-done">${esc(item.paymentStatusDisplay)}</span>` : '<span class="pd-badge">Hợp lệ</span>');
                      let actionHtml = '';
                      if (tracked) {
                        actionHtml = `<button type="button" class="pd-btn pd-btn-sm" disabled>Đã thêm</button>`;
                      } else if (item.isCancelled) {
                        actionHtml = `<span style="font-size:11px;color:#64748b;">Không thể thêm đơn hủy</span>`;
                      } else {
                        actionHtml = `<button type="button" class="pd-btn pd-btn-primary pd-btn-sm pd-add-date-pick-btn" data-ref-id="${esc(item.refId)}" ${isAdding ? 'disabled' : ''}>${isAdding ? 'Đang thêm...' : 'Thêm vào Giao SG'}</button>`;
                      }
                      return `
                        <tr>
                          <td>
                            <button type="button" class="pd-open-link pd-add-view-detail-btn" data-ref-id="${esc(item.refId)}" data-ref-no="${esc(item.refNo)}" style="font-weight:700;font-size:13px;" title="Bấm để xem chi tiết sản phẩm trên hóa đơn" ${isLoadingDetail ? 'disabled' : ''}>${esc(item.refNo)}${isLoadingDetail ? ' …' : ''}</button>
                            ${item.cashierName ? `<div style="font-size:11px;color:#64748b;">Thu ngân: ${esc(item.cashierName)}</div>` : ''}
                          </td>
                          <td>${esc(formatDateShort(item.refDate))}</td>
                          <td data-cust-ref-id="${esc(item.refId)}">${formatCustomerCellHtml(item, meta)}</td>
                          <td class="pd-num"><b>${esc(Domain.formatVndInput(item.totalAmount))} đ</b><div style="font-size:11px;color:#64748b;">Giá hóa đơn</div></td>
                          <td>${statusHtml}</td>
                          <td>${actionHtml}</td>
                        </tr>`;
                    })
                    .join('')));

      const hasMore = addDateItems.length < addDateTotal;
      return `
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
          <button class="pd-btn" id="pd-back-list">← Danh sách</button>
          <b>Thêm hóa đơn vào Giao SG</b>
        </div>

        <div class="pd-card" style="margin-bottom:10px;">
          <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:8px;">
            <button type="button" id="pd-add-today-btn" class="pd-btn pd-btn-sm ${addDateMode === 'today' ? 'pd-btn-primary' : ''}">Hôm nay</button>
            <button type="button" id="pd-add-yesterday-btn" class="pd-btn pd-btn-sm ${addDateMode === 'yesterday' ? 'pd-btn-primary' : ''}">Hôm qua</button>
            <input type="date" id="pd-add-date-input" class="pd-input" value="${esc(addDateStr)}" />
            <button type="button" id="pd-add-reload-btn" class="pd-btn pd-btn-sm" ${addDateLoading ? 'disabled' : ''}>Tải lại</button>
            <span style="font-size:12px;color:#475569;margin-left:auto;">Đang xem ngày <b>${esc(formatDateVi(addDateStr))}</b> · Hiển thị <b>${addDateItems.length}/${addDateTotal}</b> hóa đơn</span>
          </div>
          <table class="pd-table">
            <thead>
              <tr>
                <th>Số HĐ</th>
                <th>Thời gian</th>
                <th>Khách hàng</th>
                <th class="pd-num">Giá hóa đơn</th>
                <th>Trạng thái MISA</th>
                <th>Thao tác</th>
              </tr>
            </thead>
            <tbody>${listBodyHtml}</tbody>
          </table>
          ${addDateError && addDateItems.length > 0 ? `<div style="margin-top:8px;color:#dc2626;font-size:12px;">${esc(addDateError)} <button type="button" id="pd-add-retry-more-btn" class="pd-btn pd-btn-sm">Thử lại</button></div>` : ''}
          ${hasMore ? `<div style="display:flex;justify-content:center;margin-top:10px;"><button type="button" id="pd-add-load-more-btn" class="pd-btn" ${addDateLoading ? 'disabled' : ''}>${addDateLoading ? 'Đang tải thêm...' : `Tải thêm (${addDateItems.length}/${addDateTotal})`}</button></div>` : ''}
        </div>

        <div class="pd-card">
          <div style="font-size:12px;font-weight:600;margin-bottom:6px;">Tìm theo mã trên MISA (có thể tìm hóa đơn ngoài ngày đang xem)</div>
          <div style="display:flex;gap:8px;">
            <input id="pd-lookup-query" class="pd-input" style="flex:1;" placeholder="Nhập số hóa đơn (VD: 2611010638) hoặc RefID..." />
            <button id="pd-lookup-btn" class="pd-btn pd-btn-primary">Tìm trên MISA</button>
          </div>
          <div id="pd-lookup-results" style="margin-top:12px;"></div>
        </div>
      `;
    }

    function renderBackupView() {
      return `
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
          <button class="pd-btn" id="pd-back-list">← Danh sách</button>
          <b>Sao lưu & Khôi phục dữ liệu (Máy này)</b>
        </div>
        <div class="pd-card">
          <p style="margin-top:0;font-size:12px;">Xuất toàn bộ hồ sơ và lịch sử ra file JSON để sao lưu. CSV bảng chờ chỉ dùng để đối soát, không thay thế backup JSON.</p>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button id="pd-export-json-btn" class="pd-btn pd-btn-primary">Xuất Backup JSON</button>
            <button id="pd-export-csv-btn" class="pd-btn">Xuất CSV bảng đang chờ</button>
            <label class="pd-btn pd-btn-warning" style="cursor:pointer;">
              Khôi phục từ JSON
              <input id="pd-import-json-input" type="file" accept=".json" style="display:none;" />
            </label>
          </div>
          <div id="pd-backup-status" style="margin-top:10px;font-size:12px;"></div>
        </div>
      `;
    }

    function bindModalEvents() {
      if (!modalRoot) return;
      const q = (sel) => modalRoot.querySelector(sel);
      const qAll = (sel) => Array.from(modalRoot.querySelectorAll(sel));

      const jumpCancelled = q('.pd-jump-cancelled-btn');
      if (jumpCancelled) {
        jumpCancelled.addEventListener('click', () => {
          currentFilter = Domain.FILTER_KEYS.CANCELLED;
          currentView = 'list';
          render();
        });
      }

      const closeBtn = q('#pd-nav-close');
      if (closeBtn) closeBtn.addEventListener('click', closeModal);

      const navAdd = q('#pd-nav-add');
      if (navAdd) {
        navAdd.addEventListener('click', () => {
          addDateStr = getVnDateStr(0);
          addDatePage = 1;
          addDateItems = [];
          addDateTotal = 0;
          addDateError = '';
          addDateLoadedKey = '';
          currentView = 'add_invoice';
          render();
        });
      }

      const viewOpenShiftBtn = q('#pd-view-open-shift-btn');
      if (viewOpenShiftBtn) {
        viewOpenShiftBtn.addEventListener('click', () => {
          currentFilter = Domain.FILTER_KEYS.IN_DELIVERY;
          currentView = 'list';
          render();
        });
      }

      qAll('.pd-shift-open-detail-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          selectedRecordKey = btn.getAttribute('data-key');
          currentView = 'detail';
          render();
        });
      });

      let closingShift = false;
      qAll('.pd-close-shift-btn').forEach((btn) => {
        btn.addEventListener('click', async () => {
          if (closingShift || btn.disabled) return;
          const batchId = btn.getAttribute('data-batch-id');
          if (!batchId) return;
          closingShift = true;
          btn.disabled = true;
          try {
            await api.closeDeliveryShift({
              batchId,
              actor: getSafeActor(),
              operationId: Domain.createId('op_close_shift'),
              tenant: getTenant()
            });
            showToast('Đã xác nhận hoàn thành ca giao. Có thể bàn giao ca mới.', 'success');
            await refreshData();
            render();
          } catch (err) {
            closingShift = false;
            btn.disabled = false;
            showToast(err.message || 'Không thể hoàn thành ca giao.', 'error');
            await refreshData();
            render();
          }
        });
      });

      const navHandover = q('#pd-nav-handover');
      if (navHandover) {
        navHandover.addEventListener('click', () => {
          if (currentFilter === Domain.FILTER_KEYS.AWAITING_HANDOVER && selectedHandoverKeys.size > 0) {
            handoverSnapshotKeys = Array.from(selectedHandoverKeys);
          } else if (currentFilter === Domain.FILTER_KEYS.AWAITING_HANDOVER) {
            handoverSnapshotKeys = filterRecords(cachedRecords).map((r) => r.recordKey);
          } else {
            handoverSnapshotKeys = cachedRecords
              .filter((r) => Domain.matchesFilter(r, Domain.FILTER_KEYS.AWAITING_HANDOVER))
              .map((r) => r.recordKey);
          }
          currentView = 'handover_batch';
          lastHandoverOpId = null;
          render();
        });
      }

      const listSelectAll = q('#pd-list-handover-select-all');
      if (listSelectAll) {
        listSelectAll.addEventListener('change', (e) => {
          qAll('.pd-list-handover-check').forEach((cb) => {
            cb.checked = e.target.checked;
            const k = cb.getAttribute('data-key');
            if (e.target.checked) selectedHandoverKeys.add(k);
            else selectedHandoverKeys.delete(k);
          });
          if (navHandover && currentFilter === Domain.FILTER_KEYS.AWAITING_HANDOVER) {
            navHandover.textContent = `Bàn giao shipper (${selectedHandoverKeys.size})`;
          }
        });
      }

      qAll('.pd-list-handover-check').forEach((cb) => {
        cb.addEventListener('change', () => {
          const k = cb.getAttribute('data-key');
          if (cb.checked) selectedHandoverKeys.add(k);
          else selectedHandoverKeys.delete(k);
          if (listSelectAll) {
            const allCbs = qAll('.pd-list-handover-check');
            listSelectAll.checked = allCbs.length > 0 && allCbs.every((x) => x.checked);
          }
          if (navHandover && currentFilter === Domain.FILTER_KEYS.AWAITING_HANDOVER) {
            navHandover.textContent = `Bàn giao shipper (${selectedHandoverKeys.size})`;
          }
        });
      });

      const navBatch = q('#pd-nav-batch');
      if (navBatch) navBatch.addEventListener('click', () => { currentView = 'batch_receive'; lastBatchOpId = null; render(); });

      const navBackup = q('#pd-nav-backup');
      if (navBackup) navBackup.addEventListener('click', () => { currentView = 'backup'; render(); });

      const backBtn = q('#pd-back-list');
      if (backBtn) backBtn.addEventListener('click', () => { currentView = 'list'; refreshData().then(render); });

      qAll('.pd-filter-tab').forEach((btn) => {
        btn.addEventListener('click', () => {
          currentFilter = Domain.normalizeFilterKey(btn.getAttribute('data-filter'));
          render();
        });
      });

      const searchInp = q('#pd-search-input');
      if (searchInp) {
        searchInp.addEventListener('input', (e) => {
          searchQuery = e.target.value;
          render();
          const el = q('#pd-search-input');
          if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); }
        });
      }

      const dFrom = q('#pd-date-from');
      if (dFrom) dFrom.addEventListener('change', (e) => { dateFrom = e.target.value; render(); });
      const dTo = q('#pd-date-to');
      if (dTo) dTo.addEventListener('change', (e) => { dateTo = e.target.value; render(); });
      const clearBtn = q('#pd-clear-filters');
      if (clearBtn) clearBtn.addEventListener('click', () => { searchQuery = ''; dateFrom = ''; dateTo = ''; render(); });

      qAll('.pd-open-detail-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          selectedRecordKey = btn.getAttribute('data-key');
          currentView = 'detail';
          render();
        });
      });

      function openRecordShippingEditor(recObj) {
        if (!recObj) return;
        openShippingModal({
          mode: 'record',
          record: recObj,
          draftKey: recObj.recordKey,
          currentConfig: recObj.shippingConfig || null,
          getPosCustomer: () => (api.resolveRecordSender ? api.resolveRecordSender(recObj) : null),
          onSave: async (_key, normalizedConfig, meta) => {
            if (typeof api.updateShippingInfo === 'function') {
              await api.updateShippingInfo({
                recordKey: recObj.recordKey,
                expectedRevision: recObj.revision,
                shippingConfig: normalizedConfig,
                reason: meta && meta.reason ? meta.reason : '',
                actor: getSafeActor(),
                operationId: Domain.createId('op_upd_sg')
              });
            } else {
              await api.updateRecipient({
                recordKey: recObj.recordKey,
                expectedRevision: recObj.revision,
                recipient: normalizedConfig.recipient,
                isRecipientSameAsSender: normalizedConfig.isRecipientSameAsSender,
                reason: meta && meta.reason ? meta.reason : '',
                actor: getSafeActor(),
                operationId: Domain.createId('op_upd_rec')
              });
            }
            showToast('Đã cập nhật thông tin giao SG.', 'success');
            await refreshData();
            render();
          }
        });
      }

      qAll('.pd-open-edit-rec-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          const key = btn.getAttribute('data-key');
          const recObj = cachedRecords.find((item) => item.recordKey === key);
          if (recObj) openRecordShippingEditor(recObj);
        });
      });

      if (currentView === 'detail' && selectedRecordKey) {
        loadAndRenderHistory(selectedRecordKey);
        bindDetailActions();
      }

      if (currentView === 'batch_receive') {
        bindBatchReceiveActions();
      }

      if (currentView === 'handover_batch') {
        bindHandoverBatchActions();
      }

      if (currentView === 'add_invoice') {
        bindAddInvoiceActions();
      }

      if (currentView === 'backup') {
        bindBackupActions();
      }

      qAll('.pd-retry-intent-btn').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const refId = btn.getAttribute('data-ref-id');
          const intentId = btn.getAttribute('data-intent-id');
          const status = btn.getAttribute('data-status');
          const cancelReason = btn.getAttribute('data-reason') || '';
          try {
            await api.retryPendingIntent({ intentId, refId, status, cancelReason, tenant: getTenant(), actor: getSafeActor() });
            showToast('Đã khôi phục và lưu hồ sơ thành công!', 'success');
            await refreshData();
            render();
          } catch (err) {
            showToast(err.message || 'Khôi phục thất bại', 'error');
          }
        });
      });
    }

    async function loadAndRenderHistory(recordKey) {
      const container = modalRoot ? modalRoot.querySelector('#pd-history-container') : null;
      if (!container) return;
      try {
        const res = await api.getRecordWithEvents(recordKey);
        if (!res || !res.events || res.events.length === 0) {
          container.innerHTML = '<p style="color:#64748b;">Chưa có lịch sử.</p>';
          return;
        }
        const esc = Domain.escapeHtml;
        container.innerHTML = `<ul class="pd-history-list">${res.events
          .map(
            (ev) => `
          <li class="pd-history-item">
            <b>[${esc(ev.type)}]</b> ${esc(formatDateShort(ev.timestamp))} — <i>${esc(ev.actor && ev.actor.name)}</i> (v${ev.revisionBefore} → v${ev.revisionAfter})
            ${ev.reason ? `<div>Lý do: ${esc(ev.reason)}</div>` : ''}
            ${ev.note ? `<div>Ghi chú: ${esc(ev.note)}</div>` : ''}
          </li>`
          )
          .join('')}</ul>`;
      } catch (err) {
        container.innerHTML = `<p style="color:#dc2626;">Lỗi tải lịch sử: ${Domain.escapeHtml(err.message)}</p>`;
      }
    }

    function bindDetailActions() {
      const q = (sel) => modalRoot.querySelector(sel);
      const qAll = (sel) => Array.from(modalRoot.querySelectorAll(sel));
      const r = cachedRecords.find((x) => x.recordKey === selectedRecordKey);
      if (!r) return;

      const saveOutcomeBtn = q('#pd-save-outcome-btn');
      if (saveOutcomeBtn) {
        saveOutcomeBtn.addEventListener('click', async () => {
          try {
            let updates = r.lines.map((l) => {
              const accEl = q(`.pd-inp-accepted[data-line-id="${CSS.escape(l.lineId)}"]`);
              const retEl = q(`.pd-inp-return-exp[data-line-id="${CSS.escape(l.lineId)}"]`);
              return {
                lineId: l.lineId,
                acceptedQty: Number(accEl ? accEl.value : l.acceptedQty),
                returnExpectedQty: Number(retEl ? retEl.value : l.returnExpectedQty)
              };
            });
            const allZeroNow = updates.every((u) => u.acceptedQty === 0 && u.returnExpectedQty === 0);
            const allZeroBefore = r.lines.every((l) => l.acceptedQty === 0 && l.returnExpectedQty === 0);
            if (allZeroNow && allZeroBefore) {
              updates = r.lines.map((l) => ({
                lineId: l.lineId,
                acceptedQty: 0,
                returnExpectedQty: l.sentQty
              }));
            }
            const excReasonEl = q('#pd-outcome-exception-reason');
            await api.reportOutcome({
              recordKey: r.recordKey,
              expectedRevision: r.revision,
              updates,
              reason: excReasonEl ? excReasonEl.value : '',
              actor: getSafeActor(),
              operationId: Domain.createId('op_outcome')
            });
            showToast('Đã cập nhật kết quả báo hoàn.', 'success');
            await refreshData();
            render();
          } catch (err) {
            showToast(err.message, 'error');
          }
        });
      }

      const markAllBtn = q('#pd-mark-all-accepted-btn');
      if (markAllBtn) {
        markAllBtn.addEventListener('click', async () => {
          try {
            await api.markAllAccepted({
              recordKey: r.recordKey,
              expectedRevision: r.revision,
              actor: getSafeActor(),
              operationId: Domain.createId('op_all_acc')
            });
            showToast('Đã đánh dấu khách nhận toàn bộ.', 'success');
            await refreshData();
            render();
          } catch (err) {
            showToast(err.message, 'error');
          }
        });
      }

      const markShopExBtn = q('#pd-mark-shop-exchange-btn');
      if (markShopExBtn) {
        let savingEx = false;
        markShopExBtn.addEventListener('click', async () => {
          if (savingEx) return;
          if (typeof api.markShopHandledExchange !== 'function') {
            showToast('Chưa hỗ trợ ghi nhận đổi hàng trong phiên bản này.', 'warn');
            return;
          }
          savingEx = true;
          markShopExBtn.disabled = true;
          try {
            const noteEl = q('#pd-shop-exchange-note');
            await api.markShopHandledExchange({
              recordKey: r.recordKey,
              expectedRevision: r.revision,
              note: noteEl ? noteEl.value : '',
              actor: getSafeActor(),
              operationId: Domain.createId('op_shop_ex')
            });
            showToast('Đã ghi nhận: Shop tự xử lý đổi hàng.', 'success');
            await refreshData();
            render();
          } catch (err) {
            savingEx = false;
            markShopExBtn.disabled = false;
            showToast((err && err.message) || 'Không thể ghi nhận đổi hàng.', 'error');
          }
        });
      }

      const misaRefreshBtn = q('#pd-misa-refresh-btn');
      if (misaRefreshBtn) {
        let refreshingFromMisa = false;
        async function runMisaRefresh() {
          if (refreshingFromMisa) return;
          if (!deps.misaAmendment || typeof deps.misaAmendment.refreshRecordFromMisa !== 'function') {
            showToast('Chưa kết nối adapter đọc hóa đơn MISA trong phiên này.', 'warn');
            return;
          }
          refreshingFromMisa = true;
          misaRefreshBtn.disabled = true;
          misaRefreshBtn.textContent = 'Đang tải từ MISA...';
          const statusEl = q('#pd-misa-refresh-status');
          if (statusEl) {
            statusEl.style.display = 'none';
            statusEl.innerHTML = '';
          }
          try {
            const res = await deps.misaAmendment.refreshRecordFromMisa({
              recordKey: r.recordKey,
              expectedRevision: r.revision
            });
            if (res && res.ok) {
              const nowCancelled = res.record && Domain.getMisaStatus(res.record) === Domain.MISA_STATUS.CANCELLED;
              if (nowCancelled && res.changed) {
                showToast('Hóa đơn đã bị hủy trên MISA — đã chuyển sang Đã hủy.', 'info');
              } else {
                showToast(res.changed ? 'Đã cập nhật từ MISA.' : 'Dữ liệu MISA không có thay đổi mới.', res.changed ? 'success' : 'info');
              }
              await refreshData();
              render();
            } else {
              const esc = Domain.escapeHtml;
              const msg = (res && res.message) || 'Không cập nhật được từ MISA.';
              showToast(msg, 'error');
              if (statusEl) {
                statusEl.style.display = 'block';
                statusEl.innerHTML = `<div class="pd-card" style="background:#fef2f2;color:#991b1b;font-size:12px;display:flex;justify-content:space-between;align-items:center;gap:8px;">
                  <span>${esc(msg)}</span>
                  <button type="button" id="pd-misa-refresh-retry-btn" class="pd-btn pd-btn-sm">Thử lại</button>
                </div>`;
                const retryBtn = q('#pd-misa-refresh-retry-btn');
                if (retryBtn) retryBtn.addEventListener('click', runMisaRefresh);
              }
            }
          } catch (err) {
            const esc = Domain.escapeHtml;
            const msg = err.message || 'Lỗi khi đọc dữ liệu từ MISA.';
            showToast(msg, 'error');
            if (statusEl) {
              statusEl.style.display = 'block';
              statusEl.innerHTML = `<div class="pd-card" style="background:#fef2f2;color:#991b1b;font-size:12px;display:flex;justify-content:space-between;align-items:center;gap:8px;">
                <span>${esc(msg)}</span>
                <button type="button" id="pd-misa-refresh-retry-btn" class="pd-btn pd-btn-sm">Thử lại</button>
              </div>`;
              const retryBtn = q('#pd-misa-refresh-retry-btn');
              if (retryBtn) retryBtn.addEventListener('click', runMisaRefresh);
            }
          } finally {
            refreshingFromMisa = false;
            misaRefreshBtn.disabled = false;
            misaRefreshBtn.textContent = 'Cập nhật từ MISA';
          }
        }
        misaRefreshBtn.addEventListener('click', runMisaRefresh);
      }

      const cancelGiaoSgBtn = q('#pd-cancel-giao-sg-btn');
      if (cancelGiaoSgBtn) {
        cancelGiaoSgBtn.addEventListener('click', () => {
          const panel = q('#pd-cancel-giao-sg-panel');
          if (!panel) return;
          panel.style.display = 'block';
          panel.innerHTML = `
            <h4 style="margin:0 0 8px 0;">Hủy Giao SG (chỉ hủy theo dõi cục bộ, không sửa hóa đơn MISA)</h4>
            <div style="display:flex;gap:8px;flex-wrap:wrap;">
              <input id="pd-cancel-giao-sg-reason" class="pd-input" style="flex:1;min-width:220px;" placeholder="Nhập lý do hủy Giao SG (tối thiểu 1 ký tự)..." />
              <button type="button" id="pd-cancel-giao-sg-confirm" class="pd-btn pd-btn-danger">Xác nhận hủy Giao SG</button>
              <button type="button" id="pd-cancel-giao-sg-close" class="pd-btn">Đóng</button>
            </div>
          `;
          const closeBtn = q('#pd-cancel-giao-sg-close');
          if (closeBtn) closeBtn.addEventListener('click', () => { panel.style.display = 'none'; });
          const confirmBtn = q('#pd-cancel-giao-sg-confirm');
          if (confirmBtn) {
            confirmBtn.addEventListener('click', async () => {
              const reasonInp = q('#pd-cancel-giao-sg-reason');
              try {
                await api.confirmCancel({
                  recordKey: r.recordKey,
                  expectedRevision: r.revision,
                  source: 'manual_staff_confirm',
                  reason: reasonInp ? reasonInp.value : '',
                  actor: getSafeActor(),
                  operationId: Domain.createId('op_cancel_sg')
                });
                showToast('Đã hủy Giao SG cho đơn này (chỉ hủy cục bộ, không sửa MISA).', 'info');
                await refreshData();
                render();
              } catch (err) {
                showToast(err.message, 'error');
              }
            });
          }
        });
      }

      const restockBtn = q('#pd-confirm-restock-btn');
      if (restockBtn) {
        restockBtn.addEventListener('click', async () => {
          try {
            const lineUpdates = qAll('.pd-inp-restock')
              .map((el) => ({
                lineId: el.getAttribute('data-line-id'),
                deltaRestockedQty: Number(el.value || 0)
              }))
              .filter((u) => u.deltaRestockedQty > 0);
            if (lineUpdates.length === 0) {
              showToast('Chưa có số lượng nhập kho > 0.', 'warn');
              return;
            }
            await api.confirmRestock({
              recordKey: r.recordKey,
              expectedRevision: r.revision,
              lineUpdates,
              actor: getSafeActor(),
              operationId: Domain.createId('op_restock')
            });
            showToast('Đã xác nhận nhập kho MISA.', 'success');
            await refreshData();
            render();
          } catch (err) {
            showToast(err.message, 'error');
          }
        });
      }

      const undoHoBtn = q('#pd-undo-handover-btn');
      if (undoHoBtn) {
        undoHoBtn.addEventListener('click', () => {
          const panel = q('#pd-undo-handover-panel');
          if (!panel) return;
          panel.style.display = 'block';
          panel.innerHTML = `
            <h4 style="margin:0 0 8px 0;">Hoàn tác bàn giao shipper</h4>
            <div style="display:flex;gap:8px;">
              <input id="pd-undo-ho-reason" class="pd-input" style="flex:1;" placeholder="Bắt buộc nhập lý do hoàn tác (tối thiểu 1 ký tự)..." />
              <button type="button" id="pd-undo-ho-save" class="pd-btn pd-btn-danger">Xác nhận hoàn tác</button>
              <button type="button" id="pd-undo-ho-cancel" class="pd-btn">Đóng</button>
            </div>
          `;
          q('#pd-undo-ho-cancel').addEventListener('click', () => { panel.style.display = 'none'; });
          q('#pd-undo-ho-save').addEventListener('click', async () => {
            try {
              await api.undoHandover({
                recordKey: r.recordKey,
                expectedRevision: r.revision,
                reason: q('#pd-undo-ho-reason').value,
                actor: getSafeActor(),
                operationId: Domain.createId('op_undo_ho')
              });
              showToast('Đã hoàn tác bàn giao về Chờ bàn giao.', 'success');
              await refreshData();
              render();
            } catch (err) {
              showToast(err.message, 'error');
            }
          });
        });
      }

      const detailEditRecBtn = q('#pd-detail-edit-rec-btn');
      if (detailEditRecBtn) {
        detailEditRecBtn.addEventListener('click', () => {
          openShippingModal({
            mode: 'record',
            record: r,
            draftKey: r.recordKey,
            currentConfig: r.shippingConfig || null,
            getPosCustomer: () => (api.resolveRecordSender ? api.resolveRecordSender(r) : null),
            onSave: async (_key, normalizedConfig, meta) => {
              if (typeof api.updateShippingInfo === 'function') {
                await api.updateShippingInfo({
                  recordKey: r.recordKey,
                  expectedRevision: r.revision,
                  shippingConfig: normalizedConfig,
                  reason: meta && meta.reason ? meta.reason : '',
                  actor: getSafeActor(),
                  operationId: Domain.createId('op_upd_sg')
                });
              } else {
                await api.updateRecipient({
                  recordKey: r.recordKey,
                  expectedRevision: r.revision,
                  recipient: normalizedConfig.recipient,
                  isRecipientSameAsSender: normalizedConfig.isRecipientSameAsSender,
                  reason: meta && meta.reason ? meta.reason : '',
                  actor: getSafeActor(),
                  operationId: Domain.createId('op_upd_rec')
                });
              }
              showToast('Đã cập nhật thông tin giao SG.', 'success');
              await refreshData();
              render();
            }
          });
        });
      }

      const reconcileBtn = q('#pd-reconcile-misa-btn');
      if (reconcileBtn) {
        reconcileBtn.addEventListener('click', async () => {
          try {
            const res = await api.reconcileWithMisa({
              recordKey: r.recordKey,
              refId: r.refId,
              actor: getSafeActor(),
              operationId: Domain.createId('op_rec')
            });
            if (res && res.readError) {
              showToast(res.message || 'Không đọc được MISA (lỗi mạng/hết phiên). Trạng thái: Chưa xác minh.', 'warn');
            } else {
              showToast('Đã kiểm tra & đối chiếu với MISA.', 'info');
            }
            await refreshData();
            render();
          } catch (err) {
            showToast(err.message, 'error');
          }
        });
      }

      const manualCancelBtn = q('#pd-manual-cancel-btn');
      if (manualCancelBtn) {
        manualCancelBtn.addEventListener('click', () => {
          const panel = q('#pd-manual-cancel-panel');
          if (!panel) return;
          panel.style.display = 'block';
          panel.innerHTML = `
            <h4 style="margin:0 0 8px 0;">Nhân viên xác nhận đã hủy trên MISA</h4>
            <p style="margin:0 0 8px 0;font-size:12px;color:#475569;">Ghi nhận thủ công với tên người thao tác hiện tại; không xóa lịch sử hay số lượng đã đối soát.</p>
            <div style="display:flex;gap:8px;">
              <input id="pd-manual-cancel-reason" class="pd-input" style="flex:1;" placeholder="Bắt buộc nhập lý do hủy (VD: Khách báo hủy đơn trên MISA)..." />
              <button id="pd-manual-cancel-save" class="pd-btn pd-btn-danger">Xác nhận đã hủy</button>
              <button id="pd-manual-cancel-close" class="pd-btn">Đóng</button>
            </div>
          `;
          q('#pd-manual-cancel-close').addEventListener('click', () => { panel.style.display = 'none'; });
          q('#pd-manual-cancel-save').addEventListener('click', async () => {
            try {
              await api.confirmCancel({
                recordKey: r.recordKey,
                expectedRevision: r.revision,
                source: 'manual_staff_confirm',
                reason: q('#pd-manual-cancel-reason').value,
                actor: getSafeActor(),
                operationId: Domain.createId('op_mcancel')
              });
              showToast('Đã ghi nhận hóa đơn hủy trên MISA.', 'success');
              await refreshData();
              render();
            } catch (err) {
              showToast(err.message, 'error');
            }
          });
        });
      }

      const custodyNotDispatchedBtn = q('#pd-custody-not-dispatched');
      if (custodyNotDispatchedBtn) {
        custodyNotDispatchedBtn.addEventListener('click', async () => {
          try {
            await api.confirmGoodsCustody({
              recordKey: r.recordKey,
              expectedRevision: r.revision,
              custody: Domain.GOODS_CUSTODY.NOT_DISPATCHED_AT_SHOP,
              archive: true,
              reason: q('#pd-custody-reason') ? q('#pd-custody-reason').value : '',
              actor: getSafeActor(),
              operationId: Domain.createId('op_custody')
            });
            showToast('Đã xác nhận hàng chưa giao, đang ở shop và đóng theo dõi.', 'success');
            await refreshData();
            render();
          } catch (err) {
            showToast(err.message, 'error');
          }
        });
      }

      const custodyDispatchedBtn = q('#pd-custody-dispatched');
      if (custodyDispatchedBtn) {
        custodyDispatchedBtn.addEventListener('click', async () => {
          try {
            await api.confirmGoodsCustody({
              recordKey: r.recordKey,
              expectedRevision: r.revision,
              custody: Domain.GOODS_CUSTODY.DISPATCHED,
              archive: false,
              reason: q('#pd-custody-reason') ? q('#pd-custody-reason').value : '',
              actor: getSafeActor(),
              operationId: Domain.createId('op_custody')
            });
            showToast('Đã xác nhận hàng đã giao / cần thu hồi.', 'info');
            await refreshData();
            render();
          } catch (err) {
            showToast(err.message, 'error');
          }
        });
      }

      qAll('.pd-btn-adjust-open').forEach((btn) => {
        btn.addEventListener('click', () => {
          const lineId = btn.getAttribute('data-line-id');
          const line = r.lines.find((l) => l.lineId === lineId);
          const panel = q('#pd-adjust-panel');
          if (!line || !panel) return;
          const esc = Domain.escapeHtml;
          panel.style.display = 'block';
          panel.innerHTML = `
            <h4 style="margin:0 0 8px 0;">Sửa sai dòng: ${esc(line.skuCode)}</h4>
            <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:8px;">
              <label>Khách nhận: <input id="pd-adj-acc" type="number" min="0" class="pd-input pd-input-qty" value="${line.acceptedQty}"></label>
              <label>Cần trả: <input id="pd-adj-ret" type="number" min="0" class="pd-input pd-input-qty" value="${line.returnExpectedQty}"></label>
              <label>Đã về: <input id="pd-adj-rcv" type="number" min="0" class="pd-input pd-input-qty" value="${line.receivedQty}"></label>
              <label>Đã kho: <input id="pd-adj-rst" type="number" min="0" class="pd-input pd-input-qty" value="${line.restockedQty}"></label>
            </div>
            <div style="display:flex;gap:8px;">
              <input id="pd-adj-reason" class="pd-input" style="flex:1;" placeholder="Bắt buộc nhập lý do sửa sai (VD: Nhập nhầm size L thành M)..." />
              <button id="pd-adj-save" class="pd-btn pd-btn-danger">Lưu điều chỉnh</button>
              <button id="pd-adj-cancel" class="pd-btn">Hủy</button>
            </div>
          `;
          q('#pd-adj-cancel').addEventListener('click', () => { panel.style.display = 'none'; });
          q('#pd-adj-save').addEventListener('click', async () => {
            try {
              await api.adjustQuantities({
                recordKey: r.recordKey,
                expectedRevision: r.revision,
                lineId: line.lineId,
                nextQuantities: {
                  acceptedQty: Number(q('#pd-adj-acc').value),
                  returnExpectedQty: Number(q('#pd-adj-ret').value),
                  receivedQty: Number(q('#pd-adj-rcv').value),
                  restockedQty: Number(q('#pd-adj-rst').value)
                },
                reason: q('#pd-adj-reason').value,
                actor: getSafeActor(),
                operationId: Domain.createId('op_adj')
              });
              showToast('Đã lưu điều chỉnh số lượng.', 'success');
              await refreshData();
              render();
            } catch (err) {
              showToast(err.message, 'error');
            }
          });
        });
      });
    }

    function bindHandoverBatchActions() {
      const q = (sel) => modalRoot.querySelector(sel);
      const qAll = (sel) => Array.from(modalRoot.querySelectorAll(sel));
      const selectAllEl = q('#pd-handover-select-all');
      const confirmBtn = q('#pd-handover-confirm-btn');
      const summaryEl = q('#pd-handover-summary');

      const handoverViewOpenBtn = q('#pd-handover-view-open-shift-btn');
      if (handoverViewOpenBtn) {
        handoverViewOpenBtn.addEventListener('click', () => {
          currentFilter = Domain.FILTER_KEYS.IN_DELIVERY;
          currentView = 'list';
          render();
        });
      }

      const shiftState = Domain.evaluateDeliveryShiftState({
        records: cachedRecords,
        batches: cachedHandoverBatches,
        tenant: getTenant()
      });

      function updateSummary() {
        const checked = qAll('.pd-handover-check').filter((cb) => cb.checked);
        if (confirmBtn) confirmBtn.disabled = checked.length === 0 || shiftState.hasBlockingShift;
        if (!summaryEl) return;
        if (checked.length === 0) {
          summaryEl.textContent = 'Chưa chọn đơn nào để bàn giao.';
          return;
        }
        let itemsSum = 0;
        let codSum = 0;
        let missingCod = 0;
        const refNos = [];
        for (const cb of checked) {
          refNos.push(cb.getAttribute('data-refno'));
          itemsSum += Number(cb.getAttribute('data-items') || 0);
          const codAttr = cb.getAttribute('data-cod');
          if (codAttr === '' || codAttr === null) missingCod += 1;
          else codSum += Number(codAttr) || 0;
        }
        const esc = Domain.escapeHtml;
        summaryEl.innerHTML = `
          <div><b>Đã chọn ${checked.length} đơn</b> (${itemsSum} món) · <b>Số HĐ:</b> ${esc(refNos.join(', '))}</div>
          <div style="margin-top:4px;"><b>Tổng COD đã biết:</b> ${esc(Domain.formatVndInput(codSum))} đ${missingCod > 0 ? ` · <span style="color:#b45309;"><b>Có ${missingCod} đơn chưa có COD (không giả 0)</b></span>` : ''}</div>
        `;
      }

      if (selectAllEl) {
        selectAllEl.addEventListener('change', (e) => {
          qAll('.pd-handover-check').forEach((cb) => { cb.checked = e.target.checked; });
          updateSummary();
        });
      }
      qAll('.pd-handover-check').forEach((cb) => cb.addEventListener('change', updateSummary));
      updateSummary();

      if (confirmBtn) {
        confirmBtn.addEventListener('click', async () => {
          if (handoverSubmitting) return;
          const checked = qAll('.pd-handover-check').filter((cb) => cb.checked);
          if (checked.length === 0) return;
          const items = checked.map((cb) => ({
            recordKey: cb.getAttribute('data-key'),
            expectedRevision: Number(cb.getAttribute('data-rev'))
          }));
          if (!lastHandoverOpId) lastHandoverOpId = Domain.createId('op_ho');
          handoverSubmitting = true;
          try {
            const res = await api.handoverBatch({
              items,
              actor: getSafeActor(),
              operationId: lastHandoverOpId,
              tenant: getTenant()
            });
            lastHandoverOpId = null;
            selectedHandoverKeys.clear();
            handoverSnapshotKeys = null;
            showToast(`Đã bàn giao ${res.batch.refNos.length} đơn (${res.batch.totalItems} món).`, 'success', {
              label: 'Xem Đang giao',
              onClick: () => {
                currentFilter = Domain.FILTER_KEYS.IN_DELIVERY;
                currentView = 'list';
                render();
              }
            });
            currentView = 'list';
            await refreshData();
            render();
          } catch (err) {
            showToast(err.message, 'error');
            if (err && err.code === 'PREVIOUS_DELIVERY_SHIFT_OPEN') {
              await refreshData();
              render();
            }
          } finally {
            handoverSubmitting = false;
          }
        });
      }
    }

    function bindBatchReceiveActions() {
      const q = (sel) => modalRoot.querySelector(sel);
      const qAll = (sel) => Array.from(modalRoot.querySelectorAll(sel));
      const submitBtn = q('#pd-batch-submit-btn');
      if (!submitBtn) return;

      submitBtn.addEventListener('click', async () => {
        const byRecord = new Map();
        qAll('.pd-batch-qty').forEach((inp) => {
          const val = Number(inp.value || 0);
          if (val <= 0) return;
          const key = inp.getAttribute('data-key');
          const rev = Number(inp.getAttribute('data-rev'));
          const lineId = inp.getAttribute('data-line-id');
          if (!byRecord.has(key)) {
            byRecord.set(key, { recordKey: key, expectedRevision: rev, lineUpdates: [] });
          }
          byRecord.get(key).lineUpdates.push({ lineId, deltaReceivedQty: val });
        });

        const items = Array.from(byRecord.values());
        if (items.length === 0) {
          showToast('Vui lòng nhập số lượng thực nhận > 0 cho ít nhất 1 dòng.', 'warn');
          return;
        }

        const totalQty = items.reduce((sum, it) => sum + it.lineUpdates.reduce((s, l) => s + l.deltaReceivedQty, 0), 0);
        if (!lastBatchOpId) {
          lastBatchOpId = Domain.createId('batch_rcv');
        }

        try {
          const res = await api.receiveReturnBatch({
            items,
            actor: getSafeActor(),
            operationId: lastBatchOpId,
            note: q('#pd-batch-note') ? q('#pd-batch-note').value : ''
          });
          const resEl = q('#pd-batch-result');
          if (res.allOk) {
            lastBatchOpId = null;
            showToast(`Đã nhận hàng thành công ${res.succeededCount} hóa đơn (${totalQty} món).`, 'success');
            await refreshData();
            render();
          } else if (resEl) {
            const esc = Domain.escapeHtml;
            resEl.innerHTML = `<div class="pd-banner pd-banner-error"><div>
              <b>Thành công ${res.succeededCount}/${res.results.length} đơn.</b> Một số đơn lỗi (bấm Xác nhận lại để retry an toàn không cộng đôi):
              <ul>${res.results
                .filter((x) => !x.ok)
                .map((x) => `<li>${esc(x.recordKey)}: ${esc(x.error)}</li>`)
                .join('')}</ul>
            </div></div>`;
          }
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    }

    function bindAddInvoiceActions() {
      const q = (sel) => modalRoot.querySelector(sel);
      const qAll = (sel) => Array.from(modalRoot.querySelectorAll(sel));
      const lookupBtn = q('#pd-lookup-btn');
      const queryInp = q('#pd-lookup-query');
      const resultsEl = q('#pd-lookup-results');

      async function loadDatePage({ dateStr, page, append }) {
        if (typeof onFetchInvoicesByDate !== 'function') {
          addDateError = 'Chưa kết nối API tải danh sách theo ngày.';
          addDateLoading = false;
          render();
          return;
        }
        const tenant = getTenant ? getTenant() : { companyCode: '', branchId: '' };
        const scopeKey = `${tenant.companyCode}::${tenant.branchId}::${dateStr}`;
        if (addDateAbort) {
          try { addDateAbort.abort(); } catch (e) {}
        }
        addDateAbort = typeof AbortController !== 'undefined' ? new AbortController() : null;
        addDateReqSeq += 1;
        const mySeq = addDateReqSeq;

        addDateLoading = true;
        addDateError = '';
        if (!append) {
          addDateItems = [];
          addDateTotal = 0;
          addMetaByRefId = new Map();
        }
        addDateLoadedKey = scopeKey;
        render();

        try {
          const res = await onFetchInvoicesByDate({
            dateStr,
            page,
            limit: 100,
            signal: addDateAbort ? addDateAbort.signal : undefined
          });
          if (mySeq !== addDateReqSeq) return; // Stale response ignored!
          const curTenant = getTenant ? getTenant() : { companyCode: '', branchId: '' };
          if (`${curTenant.companyCode}::${curTenant.branchId}::${addDateStr}` !== scopeKey) return;

          const incoming = Array.isArray(res && res.items) ? res.items : [];
          const seen = new Set(append ? addDateItems.map((x) => x.refId) : []);
          const merged = append ? addDateItems.slice() : [];
          for (const it of incoming) {
            if (it && it.refId && !seen.has(it.refId)) {
              seen.add(it.refId);
              merged.push(it);
            }
          }
          addDateItems = merged;
          addDatePage = page;
          addDateTotal = Number(res && res.total !== undefined ? res.total : merged.length);
          addDateLoading = false;
          addDateError = '';
          render();

          if (typeof onEnqueueInvoiceMetadata === 'function' && incoming.length > 0) {
            onEnqueueInvoiceMetadata({
              items: incoming,
              tenant: curTenant,
              scopeId: mySeq,
              isScopeActive: (sid) => sid === addDateReqSeq && currentView === 'add_invoice' && Boolean(modalRoot),
              onItemUpdated: (refId, meta, sid) => {
                if (sid !== addDateReqSeq || currentView !== 'add_invoice' || !modalRoot) return;
                addMetaByRefId.set(refId, meta);
                const cell = modalRoot.querySelector(`[data-cust-ref-id="${refId}"]`);
                if (cell) {
                  cell.innerHTML = formatCustomerCellHtml({ refId, customerName: null }, meta);
                }
              }
            });
          }
        } catch (err) {
          if (mySeq !== addDateReqSeq) return;
          if (err && err.name === 'AbortError') return;
          addDateLoading = false;
          addDateError = err.message || 'Không tải được danh sách hóa đơn từ MISA.';
          render();
        }
      }

      // Auto-load current date on first render of add_invoice for this tenant+date
      const tenantNow = getTenant ? getTenant() : { companyCode: '', branchId: '' };
      const desiredKey = `${tenantNow.companyCode}::${tenantNow.branchId}::${addDateStr}`;
      if (addDateLoadedKey !== desiredKey && !addDateLoading && typeof onFetchInvoicesByDate === 'function') {
        loadDatePage({ dateStr: addDateStr, page: 1, append: false });
      }

      const todayBtn = q('#pd-add-today-btn');
      if (todayBtn) {
        todayBtn.addEventListener('click', () => {
          addDateStr = getVnDateStr(0);
          loadDatePage({ dateStr: addDateStr, page: 1, append: false });
        });
      }

      const yestBtn = q('#pd-add-yesterday-btn');
      if (yestBtn) {
        yestBtn.addEventListener('click', () => {
          addDateStr = getVnDateStr(-1);
          loadDatePage({ dateStr: addDateStr, page: 1, append: false });
        });
      }

      const dateInp = q('#pd-add-date-input');
      if (dateInp) {
        dateInp.addEventListener('change', (e) => {
          const val = String(e.target.value || '').trim();
          if (!/^\d{4}-\d{2}-\d{2}$/.test(val)) return;
          addDateStr = val;
          loadDatePage({ dateStr: addDateStr, page: 1, append: false });
        });
      }

      const reloadBtn = q('#pd-add-reload-btn');
      if (reloadBtn) {
        reloadBtn.addEventListener('click', () => {
          if (typeof onInvalidateInvoiceCache === 'function') {
            onInvalidateInvoiceCache(getTenant());
          }
          loadDatePage({ dateStr: addDateStr, page: 1, append: false });
        });
      }

      const retryBtn = q('#pd-add-retry-btn') || q('#pd-add-retry-more-btn');
      if (retryBtn) {
        retryBtn.addEventListener('click', () => {
          const nextPage = addDateItems.length > 0 ? addDatePage + 1 : 1;
          loadDatePage({ dateStr: addDateStr, page: nextPage, append: addDateItems.length > 0 });
        });
      }

      const loadMoreBtn = q('#pd-add-load-more-btn');
      if (loadMoreBtn) {
        loadMoreBtn.addEventListener('click', () => {
          loadDatePage({ dateStr: addDateStr, page: addDatePage + 1, append: true });
        });
      }

      async function handleAddByRefId(refId) {
        if (!refId || addAddingRefIds.has(refId)) return;
        addAddingRefIds.add(refId);
        render();
        try {
          await api.addInvoiceByRefId({
            refId,
            tenant: getTenant(),
            actor: getSafeActor()
          });
          showToast('Đã thêm hóa đơn vào Giao SG (Chờ bàn giao).', 'success');
          await refreshData();
        } catch (err) {
          showToast(err.message, 'error');
        } finally {
          addAddingRefIds.delete(refId);
          render();
        }
      }

      async function handleViewInvoiceDetail(refId, refNo) {
        if (!refId || addLoadingDetailRefId === refId) return;
        if (typeof onGetInvoiceDetail !== 'function' || typeof onShowInvoiceDetail !== 'function') {
          showToast('Chưa kết nối trình xem chi tiết hóa đơn.', 'warn');
          return;
        }
        addDetailReqSeq += 1;
        const myDetSeq = addDetailReqSeq;
        addLoadingDetailRefId = refId;
        const btnEl = modalRoot ? modalRoot.querySelector(`.pd-add-view-detail-btn[data-ref-id="${refId}"]`) : null;
        if (btnEl) {
          btnEl.disabled = true;
          btnEl.textContent = `${refNo || refId} …`;
        }
        try {
          const prevMeta = addMetaByRefId.get(refId);
          const detRes = await onGetInvoiceDetail({
            refId,
            tenant: getTenant(),
            forceRefresh: Boolean(prevMeta && prevMeta.status === 'error')
          });
          if (myDetSeq !== addDetailReqSeq || currentView !== 'add_invoice' || !modalRoot) return;
          if (detRes && detRes.customerName !== undefined) {
            const loadedMeta = { status: 'loaded', customerName: detRes.customerName, customerTel: detRes.customerTel || '' };
            addMetaByRefId.set(refId, loadedMeta);
            const cell = modalRoot.querySelector(`[data-cust-ref-id="${refId}"]`);
            if (cell) cell.innerHTML = formatCustomerCellHtml({ refId, customerName: null }, loadedMeta);
          }
          onShowInvoiceDetail({ data: detRes.data, context: 'giao_sg_invoice_lookup' });
        } catch (err) {
          if (myDetSeq !== addDetailReqSeq) return;
          showToast(err.message || 'Không tải được chi tiết hóa đơn.', 'error');
        } finally {
          if (myDetSeq === addDetailReqSeq) {
            addLoadingDetailRefId = null;
          }
          if (btnEl) {
            btnEl.disabled = false;
            btnEl.textContent = refNo || refId;
          }
        }
      }

      qAll('.pd-add-view-detail-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          handleViewInvoiceDetail(btn.getAttribute('data-ref-id'), btn.getAttribute('data-ref-no'));
        });
      });

      qAll('.pd-add-date-pick-btn').forEach((btn) => {
        btn.addEventListener('click', () => handleAddByRefId(btn.getAttribute('data-ref-id')));
      });

      if (!lookupBtn || !queryInp || !resultsEl) return;

      lookupBtn.addEventListener('click', async () => {
        const query = queryInp.value.trim();
        if (!query) {
          showToast('Vui lòng nhập số hóa đơn hoặc RefID.', 'warn');
          return;
        }
        resultsEl.innerHTML = 'Đang tìm hóa đơn...';
        try {
          const matches = await onOpenInvoiceSearch(query);
          if (!matches || matches.length === 0) {
            resultsEl.innerHTML = '<p style="color:#64748b;">Không tìm thấy hóa đơn phù hợp.</p>';
            return;
          }
          const esc = Domain.escapeHtml;
          resultsEl.innerHTML = `
            <p style="font-size:12px;">Chọn đúng hóa đơn cần đưa vào theo dõi (${matches.length} kết quả):</p>
            <table class="pd-table">
              <thead><tr><th>Số HĐ</th><th>Ngày</th><th>Khách hàng</th><th class="pd-num">Giá hóa đơn</th><th>Chọn</th></tr></thead>
              <tbody>
                ${matches
                  .map((m) => {
                    const tracked = isRecordTracked(m.refId);
                    return `
                  <tr>
                    <td><b>${esc(m.refNo)}</b></td>
                    <td>${esc(formatDateShort(m.refDate))}</td>
                    <td>${esc(m.customerName || 'Khách lẻ')}</td>
                    <td class="pd-num">${Number(m.totalAmount || 0).toLocaleString('vi-VN')}</td>
                    <td>${tracked ? '<button class="pd-btn pd-btn-sm" disabled>Đã thêm</button>' : `<button class="pd-btn pd-btn-primary pd-btn-sm pd-pick-invoice-btn" data-ref-id="${esc(m.refId)}">Thêm vào Giao SG</button>`}</td>
                  </tr>`;
                  })
                  .join('')}
              </tbody>
            </table>
          `;
          resultsEl.querySelectorAll('.pd-pick-invoice-btn').forEach((btn) => {
            btn.addEventListener('click', () => handleAddByRefId(btn.getAttribute('data-ref-id')));
          });
        } catch (err) {
          resultsEl.innerHTML = `<p style="color:#dc2626;">${Domain.escapeHtml(err.message)}</p>`;
        }
      });
    }

    function bindBackupActions() {
      const q = (sel) => modalRoot.querySelector(sel);
      const statusEl = q('#pd-backup-status');

      const expJsonBtn = q('#pd-export-json-btn');
      if (expJsonBtn) {
        expJsonBtn.addEventListener('click', async () => {
          try {
            const data = await api.exportBackup(getTenant());
            const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `giao-1-phan-backup-${new Date().toISOString().slice(0, 10)}.json`;
            a.click();
            URL.revokeObjectURL(url);
            if (statusEl) statusEl.textContent = `Đã xuất ${data.records.length} hồ sơ, ${data.events.length} sự kiện.`;
          } catch (err) {
            showToast(err.message, 'error');
          }
        });
      }

      const expCsvBtn = q('#pd-export-csv-btn');
      if (expCsvBtn) {
        expCsvBtn.addEventListener('click', async () => {
          const csv = Domain.generatePendingCsv(cachedRecords);
          const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = `giao-1-phan-cho-xu-ly-${new Date().toISOString().slice(0, 10)}.csv`;
          a.click();
          URL.revokeObjectURL(url);
          if (statusEl) statusEl.textContent = 'Đã xuất file CSV bảng đang chờ.';
        });
      }

      const impInput = q('#pd-import-json-input');
      if (impInput) {
        impInput.addEventListener('change', async (e) => {
          const file = e.target.files && e.target.files[0];
          if (!file) return;
          try {
            const text = await file.text();
            const payload = JSON.parse(text);
            const res = await api.importBackup({
              payload,
              expectedTenant: getTenant(),
              mode: 'abort_on_conflict'
            });
            if (!res.imported && res.conflicts && res.conflicts.length > 0) {
              const esc = Domain.escapeHtml;
              statusEl.innerHTML = `<div class="pd-banner pd-banner-error"><div>
                <b>Phát hiện ${res.conflicts.length} hồ sơ có dữ liệu hiện tại mới hơn bản backup.</b> Không tự ghi đè:
                <ul>${res.conflicts.map((c) => `<li>${esc(c.refNo)}: hiện tại v${c.currentRevision}, backup v${c.backupRevision}</li>`).join('')}</ul>
              </div></div>`;
              return;
            }
            showToast(`Khôi phục thành công ${res.importedRecords} hồ sơ.`, 'success');
            await refreshData();
            render();
          } catch (err) {
            if (statusEl) statusEl.innerHTML = `<span style="color:#dc2626;">Lỗi khôi phục: ${Domain.escapeHtml(err.message)}</span>`;
          }
        });
      }
    }

    function refreshIfOpen() {
      if (!modalRoot) return;
      refreshData().then(render).catch(() => {});
    }

    return {
      openModal,
      closeModal,
      refreshData,
      refreshIfOpen
    };
  }

  /**
   * Format VND input on typing while preserving caret position based on digit count before caret.
   * Rejects negative/invalid characters instead of stripping them into a valid number.
   */
  function handleCurrencyInput(inputEl) {
    if (!inputEl) return;
    const raw = String(inputEl.value || '');
    if (raw.trim() === '') {
      inputEl.value = '';
      inputEl.removeAttribute('data-invalid');
      return;
    }

    // Reject negative signs or letters/invalid characters
    if (/[^\d.,\s]/.test(raw)) {
      inputEl.setAttribute('data-invalid', '1');
      return;
    }

    const selStart = typeof inputEl.selectionStart === 'number' ? inputEl.selectionStart : raw.length;
    const digitsBeforeCaret = raw.slice(0, selStart).replace(/[^\d]/g, '').length;
    const allDigits = raw.replace(/[^\d]/g, '');

    if (!allDigits) {
      inputEl.value = '';
      inputEl.removeAttribute('data-invalid');
      return;
    }

    if (allDigits.length > 15 || !Number.isSafeInteger(Number(allDigits))) {
      inputEl.setAttribute('data-invalid', '1');
      return;
    }

    inputEl.removeAttribute('data-invalid');
    const formatted = Domain.formatVndInput(Number(allDigits));
    inputEl.value = formatted;

    if (typeof inputEl.setSelectionRange === 'function') {
      let seenDigits = 0;
      let newPos = 0;
      for (let i = 0; i < formatted.length; i++) {
        if (seenDigits >= digitsBeforeCaret) break;
        if (/\d/.test(formatted[i])) seenDigits += 1;
        newPos = i + 1;
      }
      if (digitsBeforeCaret === 0) newPos = 0;
      try {
        inputEl.setSelectionRange(newPos, newPos);
      } catch (e) {}
    }
  }

  /**
   * Popup form for "Giao SG" (Hidden POS Sender, Legacy pre-07/2025 Recipient Address,
   * Simplified Goods COD + Shipping Fee, Single "Giao 1 phần" Checkbox).
   */
  function openShippingModal({
    mode = 'draft',
    record = null,
    draftKey,
    currentConfig,
    getPosCustomer,
    getInvoiceAmount,
    addressProvider,
    onSave,
    onClear
  }) {
    if (typeof document === 'undefined' || !document.body) return;
    const existing = document.getElementById('pd-sg-modal-root');
    if (existing) existing.remove();

    const esc = Domain.escapeHtml;
    const AddressMod = typeof window !== 'undefined' ? window.PartialDeliveryAddress : (typeof require === 'function' ? require('./address-provider.js') : null);
    const addrProv = addressProvider || (AddressMod ? AddressMod.createAddressProvider() : null);

    const isRecordMode = mode === 'record';
    const isEditMode = Boolean(currentConfig);
    const recInit = currentConfig && currentConfig.recipient ? currentConfig.recipient : {};
    const isLegacySavedTextOnly = Boolean(
      isEditMode && !recInit.provinceCode && (recInit.address || recInit.fullAddress) && recInit.addressSource !== 'manual_fallback'
    );

    const initGoodsStr = isEditMode && currentConfig.goodsCod !== null && currentConfig.goodsCod !== undefined
      ? Domain.formatVndInput(currentConfig.goodsCod)
      : '';
    const initShipStr = isEditMode && currentConfig.shippingFee !== null && currentConfig.shippingFee !== undefined
      ? Domain.formatVndInput(currentConfig.shippingFee)
      : '';
    const isHistoricalFeeMode = Boolean(
      isRecordMode &&
      isEditMode &&
      (currentConfig.payer === 'sender_shop' || currentConfig.collectionMode === 'collect_separately')
    );
    const isHandedOverRecord = Boolean(
      isRecordMode &&
      record &&
      Domain.getHandoverStatus(record) === Domain.HANDOVER_STATUS.HANDED_OVER
    );
    const initAllowPartial = Boolean(isEditMode && currentConfig.allowPartialDelivery);
    const initExpQty = isEditMode && currentConfig.expectedReturnQty !== null && currentConfig.expectedReturnQty !== undefined
      ? String(currentConfig.expectedReturnQty)
      : '';
    const initExpText = isEditMode && currentConfig.expectedReturnItemText ? String(currentConfig.expectedReturnItemText) : '';

    const overlay = document.createElement('div');
    overlay.id = 'pd-sg-modal-root';
    overlay.className = 'pd-overlay';
    if (isRecordMode) {
      overlay.style.zIndex = '2147483647';
    }

    const modalTitle = isRecordMode
      ? 'Bổ sung / Sửa thông tin giao SG'
      : (isEditMode ? 'Sửa thông tin Giao SG' : 'Giao SG — Thông tin giao nội thành');
    const saveBtnLabel = isRecordMode ? 'Lưu thông tin giao SG' : 'Lưu giao SG';
    const senderCheckText = isRecordMode
      ? 'Người gửi (CTV theo hóa đơn): Đang kiểm tra...'
      : 'Người gửi (CTV POS): Đang kiểm tra...';

    overlay.innerHTML = `
      <div class="pd-modal pd-sg-modal" role="dialog" aria-label="Thông tin Giao SG">
        <div class="pd-header">
          <h2 class="pd-header-title">${esc(modalTitle)}</h2>
          <button type="button" class="pd-close-x" id="pd-sg-close-top" aria-label="Đóng" title="Đóng">×</button>
        </div>
        <div class="pd-body">
          <div id="pd-sg-error" class="pd-banner pd-banner-error" style="display:none;"></div>
          ${
            isHandedOverRecord
              ? `<div class="pd-banner pd-banner-warn" style="margin-bottom:10px;">Đơn đã bàn giao shipper: thay đổi chỉ áp dụng cho thông tin giao hiện tại, không sửa dữ liệu MISA, không đổi snapshot COD trong đợt bàn giao và không chứng minh shipper đã thu số tiền mới.</div>`
              : ''
          }

          <div id="pd-sg-sender-status-bar" class="pd-banner pd-banner-info" style="margin-bottom:10px;">
            <span id="pd-sg-sender-status-text">${esc(senderCheckText)}</span>
            <button type="button" class="pd-btn pd-btn-sm" id="pd-sg-sender-retry" style="display:none;">Thử lại</button>
          </div>

          <div class="pd-form-section">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:6px;flex-wrap:wrap;">
              <h4 style="margin:0;">1. Người nhận <span style="font-weight:400;font-size:11px;color:#64748b;">(Có thể bổ sung người nhận sau)</span></h4>
              <label style="font-size:12px;font-weight:600;color:#1e40af;cursor:pointer;display:inline-flex;align-items:center;gap:6px;">
                <input type="checkbox" id="pd-sg-same-as-sender" ${isEditMode && currentConfig.isRecipientSameAsSender ? 'checked' : ''} />
                <span>Người nhận là CTV/người gửi</span>
              </label>
            </div>
            <div style="font-size:11px;color:#475569;margin-bottom:8px;">Địa chỉ theo danh mục trước sáp nhập 07/2025</div>
            <div class="pd-form-grid">
              <div>
                <label class="pd-field-label">Tên người nhận</label>
                <input id="pd-sg-rec-name" class="pd-input" style="width:100%;" value="${esc(recInit.name || '')}" placeholder="Tên khách nhận hàng..." />
              </div>
              <div>
                <label class="pd-field-label pd-field-label-highlight-tel">
                  <span>Số điện thoại người nhận</span>
                  <span class="pd-tel-hint-pill">Ưu tiên nhập</span>
                </label>
                <input id="pd-sg-rec-tel" type="tel" inputmode="tel" class="pd-input pd-input-highlight-tel" style="width:100%;" value="${esc(recInit.tel || '')}" placeholder="Nhập SĐT khách nhận..." />
              </div>
            </div>

            <div id="pd-sg-addr-legacy-saved" style="display:${isLegacySavedTextOnly || (isEditMode && recInit.addressSource === 'sender_snapshot') ? 'block' : 'none'};margin-top:8px;">
              <label class="pd-field-label" id="pd-sg-saved-addr-label">${recInit.addressSource === 'sender_snapshot' ? 'Địa chỉ lấy từ CTV/người gửi' : 'Địa chỉ đã lưu'}</label>
              <input id="pd-sg-rec-saved-addr" class="pd-input" style="width:100%;" value="${esc(recInit.fullAddress || recInit.address || '')}" />
              <button type="button" class="pd-btn pd-btn-sm" id="pd-sg-switch-3level" style="margin-top:6px;">Chỉnh địa chỉ (3 cấp)</button>
            </div>

            <div id="pd-sg-addr-dropdowns" style="display:${isLegacySavedTextOnly || (isEditMode && recInit.addressSource === 'sender_snapshot') ? 'none' : 'block'};margin-top:8px;">
              <div id="pd-sg-addr-api-err" class="pd-banner pd-banner-error" style="display:none;margin-bottom:6px;">
                <span id="pd-sg-addr-api-err-text">Không tải được danh mục địa chỉ.</span>
                <div style="display:flex;gap:6px;">
                  <button type="button" class="pd-btn pd-btn-sm" id="pd-sg-addr-retry">Thử lại</button>
                  <button type="button" class="pd-btn pd-btn-sm" id="pd-sg-addr-manual-toggle">Nhập địa chỉ tay</button>
                </div>
              </div>
              <div class="pd-form-grid">
                <div>
                  <label class="pd-field-label">Tỉnh/TP</label>
                  <div class="pd-combo-wrap">
                    <input id="pd-sg-prov" type="text" autocomplete="off" class="pd-input pd-combo-input" placeholder="Chọn hoặc gõ tìm Tỉnh/TP..." />
                    <span class="pd-combo-arrow">▾</span>
                    <div id="pd-sg-prov-list" class="pd-combo-list"></div>
                  </div>
                </div>
                <div>
                  <label class="pd-field-label">Quận/Huyện</label>
                  <div class="pd-combo-wrap">
                    <input id="pd-sg-dist" type="text" autocomplete="off" class="pd-input pd-combo-input" placeholder="Chọn hoặc gõ tìm Quận/Huyện..." disabled />
                    <span class="pd-combo-arrow">▾</span>
                    <div id="pd-sg-dist-list" class="pd-combo-list"></div>
                  </div>
                </div>
                <div>
                  <label class="pd-field-label">Phường/Xã</label>
                  <div class="pd-combo-wrap">
                    <input id="pd-sg-ward" type="text" autocomplete="off" class="pd-input pd-combo-input" placeholder="Chọn hoặc gõ tìm Phường/Xã..." disabled />
                    <span class="pd-combo-arrow">▾</span>
                    <div id="pd-sg-ward-list" class="pd-combo-list"></div>
                  </div>
                </div>
                <div>
                  <label class="pd-field-label">Số nhà, tên đường</label>
                  <input id="pd-sg-rec-street" class="pd-input" style="width:100%;" value="${esc(recInit.streetAddress || '')}" placeholder="VD: 123 Nguyễn Trãi" />
                </div>
              </div>
              <div id="pd-sg-addr-preview" style="font-size:11px;color:#0369a1;margin-top:6px;"></div>
            </div>

            <div id="pd-sg-addr-manual-wrap" style="display:none;margin-top:8px;">
              <label class="pd-field-label">Địa chỉ giao chi tiết (nhập tay) *</label>
              <input id="pd-sg-rec-manual-addr" class="pd-input" style="width:100%;" value="" placeholder="Số nhà, đường, phường/xã, quận/huyện, tỉnh/TP..." />
            </div>

            <div style="margin-top:8px;">
              <label class="pd-field-label">Ghi chú giao hàng</label>
              <input id="pd-sg-rec-note" class="pd-input" style="width:100%;" value="${esc(recInit.note || '')}" placeholder="VD: Giao giờ hành chính, gọi trước..." />
            </div>
          </div>

          <div class="pd-form-section">
            <h4>2. Phí ship và Thu hộ (COD)</h4>
            <div class="pd-form-grid">
              <div>
                <label class="pd-field-label">Tiền hàng cần thu hộ (VND)${isRecordMode ? '' : ' *'}</label>
                <input id="pd-sg-goods-cod" type="text" inputmode="numeric" class="pd-input" style="width:100%;" value="${esc(initGoodsStr)}" placeholder="VD: 500.000 (hoặc 0)" />
                <label style="display:flex;align-items:center;gap:6px;margin-top:6px;font-size:12px;cursor:pointer;">
                  <input type="checkbox" id="pd-sg-use-invoice-amount" /> Lấy tiền hàng từ hóa đơn
                </label>
                <div id="pd-sg-invoice-amount-hint" style="font-size:11px;color:#64748b;margin-top:4px;"></div>
              </div>
              <div>
                <label class="pd-field-label">Phí ship (VND)${isRecordMode ? '' : ' *'}</label>
                <input id="pd-sg-ship-fee" type="text" inputmode="numeric" class="pd-input" style="width:100%;" value="${esc(initShipStr)}" placeholder="VD: 30.000 (hoặc 0)" />
              </div>
            </div>
            <div id="pd-sg-cod-preview" class="pd-cod-preview"></div>
          </div>

          <div class="pd-form-section" style="margin-bottom:0;">
            <h4>3. Giao hàng</h4>
            <label style="font-size:13px;cursor:pointer;display:flex;align-items:center;gap:8px;">
              <input type="checkbox" id="pd-sg-allow-partial" ${initAllowPartial ? 'checked' : ''} />
              <span>Giao 1 phần</span>
            </label>
            <div id="pd-sg-expected-return-wrap" style="display:${initAllowPartial ? 'grid' : 'none'};margin-top:10px;" class="pd-form-grid">
              <div>
                <label class="pd-field-label">Số lượng hàng dự kiến hoàn về</label>
                <input id="pd-sg-exp-ret-qty" type="text" inputmode="numeric" class="pd-input" style="width:100%;" value="${esc(initExpQty)}" placeholder="Không bắt buộc (VD: 1)" />
              </div>
              <div>
                <label class="pd-field-label">Tên món hàng dự kiến hoàn về</label>
                <input id="pd-sg-exp-ret-text" type="text" class="pd-input" style="width:100%;" value="${esc(initExpText)}" placeholder="Không bắt buộc (VD: Quần đen L)" />
              </div>
            </div>
            ${
              isRecordMode
                ? `<div style="margin-top:10px;">
                    <label class="pd-field-label">Lý do sửa (tùy chọn)</label>
                    <input id="pd-sg-reason" type="text" class="pd-input" style="width:100%;" placeholder="VD: Bổ sung SĐT khách / cập nhật COD..." />
                  </div>`
                : ''
            }
          </div>
        </div>
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:12px 20px;border-top:1px solid #e2e8f0;background:#f8fafc;">
          <div>
            ${!isRecordMode && isEditMode ? '<button type="button" class="pd-btn pd-btn-danger" id="pd-sg-clear-btn">Xóa cấu hình giỏ này</button>' : ''}
          </div>
          <div style="display:flex;gap:8px;">
            <button type="button" class="pd-btn" id="pd-sg-cancel-btn">Đóng</button>
            <button type="button" class="pd-btn pd-btn-primary" id="pd-sg-save-btn">${esc(saveBtnLabel)}</button>
          </div>
        </div>
      </div>
    `;

    document.body.appendChild(overlay);

    const q = (sel) => overlay.querySelector(sel);
    let isClosed = false;
    let isSaving = false;
    let moneyEdited = false;
    let senderFetchSeq = 0;
    let senderLoading = false;
    let resolvedSender = isEditMode && currentConfig.sender
      ? JSON.parse(JSON.stringify(currentConfig.sender))
      : null;

    let addressMode = isLegacySavedTextOnly
      ? 'legacy_saved_text'
      : (isEditMode && recInit.addressSource === 'sender_snapshot' ? 'sender_snapshot' : 'legacy_v1_api');
    let addressReqSeq = 0;
    let provinceUserPicked = Boolean(isEditMode && recInit.provinceCode);
    const sameAsSenderEl = q('#pd-sg-same-as-sender');

    function copySenderToRecipient() {
      if (!resolvedSender || !(resolvedSender.name || resolvedSender.tel || resolvedSender.address)) {
        if (sameAsSenderEl) sameAsSenderEl.checked = false;
        const errEl = q('#pd-sg-error');
        errEl.style.display = 'block';
        errEl.textContent = senderLoading
          ? (isRecordMode ? 'Đang tải thông tin CTV của hóa đơn, vui lòng đợi rồi tick lại.' : 'Đang tải thông tin CTV từ POS, vui lòng đợi rồi tick lại.')
          : (isRecordMode
            ? 'Chưa xác minh được đầy đủ CTV/người gửi của hóa đơn này nên không thể tự điền. Bạn vẫn có thể bỏ tick để nhập người nhận riêng hoặc để trống.'
            : 'Chưa xác minh được CTV/người gửi trên POS. Hãy chọn CTV trên POS hoặc bỏ tick để nhập riêng.');
        return;
      }
      q('#pd-sg-error').style.display = 'none';
      q('#pd-sg-rec-name').value = resolvedSender.name || '';
      q('#pd-sg-rec-tel').value = resolvedSender.tel || '';
      addressMode = 'sender_snapshot';
      q('#pd-sg-addr-dropdowns').style.display = 'none';
      q('#pd-sg-addr-manual-wrap').style.display = 'none';
      q('#pd-sg-addr-legacy-saved').style.display = 'block';
      if (q('#pd-sg-saved-addr-label')) q('#pd-sg-saved-addr-label').textContent = 'Địa chỉ lấy từ CTV/người gửi';
      q('#pd-sg-rec-saved-addr').value = resolvedSender.address || '';
    }

    if (sameAsSenderEl) {
      sameAsSenderEl.addEventListener('change', (e) => {
        if (e.target.checked) {
          copySenderToRecipient();
        } else {
          // Keep copied values as editable input!
          if (addressMode === 'sender_snapshot') {
            addressMode = 'legacy_saved_text';
            if (q('#pd-sg-saved-addr-label')) q('#pd-sg-saved-addr-label').textContent = 'Địa chỉ giao (nhập riêng)';
          }
        }
      });
    }

    function onRecipientEditedAfterCopy() {
      if (sameAsSenderEl && sameAsSenderEl.checked) {
        sameAsSenderEl.checked = false;
        if (addressMode === 'sender_snapshot') {
          addressMode = 'legacy_saved_text';
          if (q('#pd-sg-saved-addr-label')) q('#pd-sg-saved-addr-label').textContent = 'Địa chỉ giao (đã chỉnh sửa)';
        }
      }
    }
    q('#pd-sg-rec-name').addEventListener('input', onRecipientEditedAfterCopy);
    q('#pd-sg-rec-tel').addEventListener('input', onRecipientEditedAfterCopy);
    q('#pd-sg-rec-saved-addr').addEventListener('input', onRecipientEditedAfterCopy);
    let provincesList = [];
    let districtsList = [];
    let wardsList = [];

    function onEscKeyDown(e) {
      if (e.key === 'Escape') {
        if (isRecordMode && typeof e.stopPropagation === 'function') {
          e.stopPropagation();
        }
        closePopup();
      }
    }
    if (typeof document.addEventListener === 'function') {
      document.addEventListener('keydown', onEscKeyDown);
    }

    function closePopup() {
      if (isClosed) return;
      isClosed = true;
      senderFetchSeq += 1;
      addressReqSeq += 1;
      if (typeof document.removeEventListener === 'function') {
        document.removeEventListener('keydown', onEscKeyDown);
      }
      overlay.remove();
    }

    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) closePopup();
    });
    q('#pd-sg-close-top').addEventListener('click', closePopup);
    q('#pd-sg-cancel-btn').addEventListener('click', closePopup);

    // 1. Auto-resolve hidden POS sender
    async function loadHiddenSender() {
      const statusTextEl = q('#pd-sg-sender-status-text');
      const retryBtn = q('#pd-sg-sender-retry');
      const seq = ++senderFetchSeq;
      senderLoading = true;
      retryBtn.style.display = 'none';
      statusTextEl.textContent = isRecordMode
        ? 'Người gửi (CTV theo hóa đơn): Đang kiểm tra...'
        : 'Người gửi (CTV POS): Đang kiểm tra...';

      try {
        const res = getPosCustomer ? await Promise.resolve(getPosCustomer()) : null;
        if (isClosed || seq !== senderFetchSeq) return;
        senderLoading = false;

        if (!res || res.found === false) {
          resolvedSender = null;
          statusTextEl.textContent = 'Chưa có thông tin CTV/người gửi. Bạn vẫn có thể lưu Giao SG.';
          retryBtn.style.display = 'inline-block';
          return;
        }
        const missing = [];
        if (!res.name) missing.push('tên');
        if (!res.customerId) missing.push('ID khách');
        if (!res.tel) missing.push('SĐT');
        if (!res.address) missing.push('địa chỉ');
        resolvedSender = {
          source: res.source || (isRecordMode ? 'misa_invoice_customer' : 'pos_customer'),
          customerId: res.customerId || '',
          name: res.name || '',
          tel: res.tel || '',
          address: res.address || ''
        };
        statusTextEl.textContent = isRecordMode
          ? `Người gửi (CTV theo hóa đơn): ${res.name}`
          : `Người gửi (CTV POS): ${res.name || 'Chưa có tên'}`;
        if (missing.length) {
          statusTextEl.textContent += ` — Chưa có ${missing.join('/')}, vẫn lưu được.`;
          retryBtn.style.display = 'inline-block';
        }
      } catch (err) {
        if (isClosed || seq !== senderFetchSeq) return;
        senderLoading = false;
        resolvedSender = null;
        statusTextEl.textContent = 'Chưa tải được CTV/người gửi. Bạn vẫn có thể lưu Giao SG hoặc bấm Thử lại.';
        retryBtn.style.display = 'inline-block';
      }
    }

    q('#pd-sg-sender-retry').addEventListener('click', loadHiddenSender);
    loadHiddenSender();

    // 2. Currency formatting & COD preview
    let goodsCodSource = (currentConfig && currentConfig.goodsCodSource) || 'manual';
    let invoiceAmountSeq = 0;
    let invoiceAmountLoading = false;
    const invoiceAmountCheck = q('#pd-sg-use-invoice-amount');
    if (invoiceAmountCheck) invoiceAmountCheck.addEventListener('change', async () => {
      const seq = ++invoiceAmountSeq;
      const hint = q('#pd-sg-invoice-amount-hint');
      if (!invoiceAmountCheck.checked) {
        invoiceAmountLoading = false;
        goodsCodSource = 'manual';
        if (hint) hint.textContent = '';
        return;
      }
      try {
        invoiceAmountLoading = true;
        if (hint) hint.textContent = 'Đang lấy tiền hóa đơn...';
        let amount;
        if (typeof getInvoiceAmount === 'function') amount = await getInvoiceAmount();
        else if (isRecordMode && record) {
          const snap = record.latestMisaSnapshot || record.misaSnapshot || record;
          amount = snap.totalAmount;
        }
        if (isClosed || seq !== invoiceAmountSeq || !invoiceAmountCheck.checked) return;
        if (amount === null || amount === undefined || amount === '') throw new Error('Chưa có giá hóa đơn. Hãy cập nhật từ MISA hoặc nhập tay.');
        amount = Domain.parseVndAmount(amount);
        const input = q('#pd-sg-goods-cod');
        input.value = Domain.formatVndInput(amount);
        input.removeAttribute('data-invalid');
        goodsCodSource = 'invoice_total';
        moneyEdited = (input.value !== initGoodsStr || q('#pd-sg-ship-fee').value !== initShipStr);
        if (hint) hint.textContent = 'Đã lấy tổng tiền hóa đơn; phí ship tính riêng. Kiểm tra lại nếu khách đã trả trước.';
        updateCodPreview();
      } catch (error) {
        if (isClosed || seq !== invoiceAmountSeq) return;
        invoiceAmountCheck.checked = false;
        if (hint) hint.textContent = error.message || 'Không lấy được tiền hóa đơn, vui lòng nhập tay.';
      } finally {
        if (seq === invoiceAmountSeq) invoiceAmountLoading = false;
      }
    });
    function updateCodPreview() {
      const gEl = q('#pd-sg-goods-cod');
      const sEl = q('#pd-sg-ship-fee');
      const previewEl = q('#pd-sg-cod-preview');

      if (gEl.getAttribute('data-invalid') === '1' || sEl.getAttribute('data-invalid') === '1') {
        previewEl.textContent = 'Số tiền không hợp lệ (chỉ nhập số nguyên không âm).';
        return;
      }
      if (!gEl.value.trim() && !sEl.value.trim()) {
        previewEl.textContent = isRecordMode
          ? 'Chưa khai báo COD (có thể lưu thông tin nhận trước, hoặc nhập đủ 2 khoản để tính COD).'
          : 'Nhập đủ tiền hàng và phí ship để tính tổng COD.';
        return;
      }
      if (!gEl.value.trim() || !sEl.value.trim()) {
        previewEl.textContent = 'Vui lòng nhập đủ cả Tiền hàng cần thu hộ và Phí ship (có thể nhập 0).';
        return;
      }
      if (!moneyEdited && isHistoricalFeeMode && currentConfig.totalCod !== null && currentConfig.totalCod !== undefined) {
        const sepNote = currentConfig.separateShippingFee
          ? ` (+ ship riêng ${Domain.formatVndInput(currentConfig.separateShippingFee)} đ)`
          : '';
        previewEl.innerHTML = `<b>Tổng COD hiện tại (giữ quy ước cũ):</b> ${Domain.formatVndInput(currentConfig.totalCod)} đ${esc(sepNote)} · <span style="color:#475569;">Sửa tiền hàng/phí ship sẽ áp dụng Tiền hàng + Phí ship.</span>`;
        return;
      }
      try {
        const totals = Domain.computeShippingTotals({
          goodsCod: gEl.value,
          shippingFee: sEl.value,
          payer: 'recipient',
          collectionMode: 'add_to_cod'
        });
        previewEl.innerHTML = `<b>Tổng COD cần thu:</b> ${Domain.formatVndInput(totals.totalCod)} đ (Tiền hàng + Phí ship)`;
      } catch (e) {
        previewEl.textContent = e.message;
      }
    }

    q('#pd-sg-goods-cod').addEventListener('input', (e) => {
      invoiceAmountSeq++;
      invoiceAmountLoading = false;
      if (invoiceAmountCheck) invoiceAmountCheck.checked = false;
      goodsCodSource = 'manual';
      if (q('#pd-sg-invoice-amount-hint')) q('#pd-sg-invoice-amount-hint').textContent = '';
      handleCurrencyInput(e.target);
      moneyEdited = (q('#pd-sg-goods-cod').value !== initGoodsStr || q('#pd-sg-ship-fee').value !== initShipStr);
      updateCodPreview();
    });
    q('#pd-sg-ship-fee').addEventListener('input', (e) => {
      handleCurrencyInput(e.target);
      moneyEdited = (q('#pd-sg-goods-cod').value !== initGoodsStr || q('#pd-sg-ship-fee').value !== initShipStr);
      updateCodPreview();
    });
    updateCodPreview();

    // 3. Legacy 3-level address single searchable comboboxes
    function createSearchableCombobox(inputEl, listEl, { placeholder, onChange }) {
      let items = [];
      let selectedItem = null;
      let activeIdx = -1;

      function hideList() {
        if (listEl) listEl.style.display = 'none';
        activeIdx = -1;
      }

      function renderList(filtered) {
        if (!listEl) return;
        if (!filtered || filtered.length === 0) {
          listEl.innerHTML = '<div class="pd-combo-empty">Không tìm thấy kết quả phù hợp</div>';
        } else {
          listEl.innerHTML = filtered
            .map(
              (it, idx) =>
                `<div class="pd-combo-item ${idx === activeIdx ? 'active' : ''}" data-code="${esc(it.code)}">${esc(it.name)}</div>`
            )
            .join('');
          if (typeof listEl.querySelectorAll === 'function') {
            listEl.querySelectorAll('.pd-combo-item').forEach((el) => {
              el.addEventListener('mousedown', (e) => {
                e.preventDefault();
                const code = Number(el.getAttribute('data-code'));
                const found = items.find((x) => x.code === code);
                if (found) {
                  pickItem(found);
                }
              });
            });
          }
        }
        listEl.style.display = 'block';
      }

      function pickItem(item) {
        selectedItem = item || null;
        if (inputEl) inputEl.value = selectedItem ? selectedItem.name : '';
        hideList();
        if (onChange) onChange(selectedItem);
      }

      if (inputEl) {
        inputEl.addEventListener('focus', () => {
          if (inputEl.disabled) return;
          const filtered = addrProv ? addrProv.filterItems(items, '') : items;
          renderList(filtered);
        });

        inputEl.addEventListener('input', () => {
          if (inputEl.disabled) return;
          const qText = inputEl.value;
          if (!qText.trim()) {
            if (selectedItem) {
              selectedItem = null;
              if (onChange) onChange(null);
            }
          }
          const filtered = addrProv ? addrProv.filterItems(items, qText) : items;
          activeIdx = filtered.length > 0 ? 0 : -1;
          renderList(filtered);
        });

        inputEl.addEventListener('keydown', (e) => {
          if (!listEl || listEl.style.display !== 'block') return;
          const filtered = addrProv ? addrProv.filterItems(items, inputEl.value) : items;
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            activeIdx = Math.min(filtered.length - 1, activeIdx + 1);
            renderList(filtered);
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            activeIdx = Math.max(0, activeIdx - 1);
            renderList(filtered);
          } else if (e.key === 'Enter' && activeIdx >= 0 && filtered[activeIdx]) {
            e.preventDefault();
            pickItem(filtered[activeIdx]);
          }
        });

        inputEl.addEventListener('blur', () => {
          setTimeout(() => {
            if (isClosed) return;
            hideList();
            if (inputEl) {
              inputEl.value = selectedItem ? selectedItem.name : '';
            }
          }, 120);
        });
      }

      return {
        setItems(newItems, preselectCode) {
          items = Array.isArray(newItems) ? newItems : [];
          selectedItem = preselectCode ? items.find((x) => Number(x.code) === Number(preselectCode)) || null : null;
          if (inputEl) {
            inputEl.value = selectedItem ? selectedItem.name : '';
            inputEl.placeholder = placeholder;
            inputEl.disabled = false;
          }
          hideList();
        },
        setLoading(loadingText) {
          items = [];
          selectedItem = null;
          if (inputEl) {
            inputEl.value = '';
            inputEl.placeholder = loadingText || '-- Đang tải --';
            inputEl.disabled = true;
          }
          hideList();
        },
        resetDisabled(emptyText) {
          items = [];
          selectedItem = null;
          if (inputEl) {
            inputEl.value = '';
            inputEl.placeholder = emptyText || placeholder;
            inputEl.disabled = true;
          }
          hideList();
        },
        getSelected() {
          return selectedItem;
        }
      };
    }

    function updateAddressPreview() {
      const prevEl = q('#pd-sg-addr-preview');
      if (!prevEl) return;
      const pSel = provCombo.getSelected();
      const dSel = distCombo.getSelected();
      const wSel = wardCombo.getSelected();
      const street = q('#pd-sg-rec-street').value.trim();
      const parts = [
        street,
        wSel ? wSel.name : '',
        dSel ? dSel.name : '',
        pSel ? pSel.name : ''
      ].filter(Boolean);
      prevEl.textContent = parts.length > 0 ? `Địa chỉ đầy đủ: ${parts.join(', ')}` : '';
    }

    const provCombo = createSearchableCombobox(q('#pd-sg-prov'), q('#pd-sg-prov-list'), {
      placeholder: 'Chọn hoặc gõ tìm Tỉnh/TP...',
      onChange: (item) => {
        provinceUserPicked = Boolean(item);
        loadDistrictsForProvince(item ? item.code : null, null, null);
      }
    });

    const distCombo = createSearchableCombobox(q('#pd-sg-dist'), q('#pd-sg-dist-list'), {
      placeholder: 'Chọn hoặc gõ tìm Quận/Huyện...',
      onChange: (item) => {
        loadWardsForDistrict(item ? item.code : null, null);
      }
    });

    const wardCombo = createSearchableCombobox(q('#pd-sg-ward'), q('#pd-sg-ward-list'), {
      placeholder: 'Chọn hoặc gõ tìm Phường/Xã...',
      onChange: () => {
        updateAddressPreview();
      }
    });

    async function loadWardsForDistrict(districtCode, preselectWardCode) {
      const seq = ++addressReqSeq;
      if (!districtCode || !addrProv) {
        wardCombo.resetDisabled('Chọn hoặc gõ tìm Phường/Xã...');
        updateAddressPreview();
        return;
      }
      wardCombo.setLoading('-- Đang tải Phường/Xã --');
      try {
        const list = await addrProv.getWards(districtCode);
        if (isClosed || seq !== addressReqSeq) return;
        wardCombo.setItems(list, preselectWardCode);
        q('#pd-sg-addr-api-err').style.display = 'none';
        updateAddressPreview();
      } catch (err) {
        if (isClosed || seq !== addressReqSeq) return;
        wardCombo.resetDisabled('Lỗi tải Phường/Xã');
        q('#pd-sg-addr-api-err').style.display = 'flex';
        q('#pd-sg-addr-api-err-text').textContent = err.message || 'Không tải được Phường/Xã.';
      }
    }

    async function loadDistrictsForProvince(provinceCode, preselectDistrictCode, preselectWardCode) {
      const seq = ++addressReqSeq;
      wardCombo.resetDisabled('Chọn hoặc gõ tìm Phường/Xã...');
      if (!provinceCode || !addrProv) {
        distCombo.resetDisabled('Chọn hoặc gõ tìm Quận/Huyện...');
        updateAddressPreview();
        return;
      }
      distCombo.setLoading('-- Đang tải Quận/Huyện --');
      try {
        const list = await addrProv.getDistricts(provinceCode);
        if (isClosed || seq !== addressReqSeq) return;
        distCombo.setItems(list, preselectDistrictCode);
        q('#pd-sg-addr-api-err').style.display = 'none';
        updateAddressPreview();
        if (preselectDistrictCode) {
          await loadWardsForDistrict(preselectDistrictCode, preselectWardCode);
        }
      } catch (err) {
        if (isClosed || seq !== addressReqSeq) return;
        distCombo.resetDisabled('Lỗi tải Quận/Huyện');
        q('#pd-sg-addr-api-err').style.display = 'flex';
        q('#pd-sg-addr-api-err-text').textContent = err.message || 'Không tải được Quận/Huyện.';
      }
    }

    async function loadProvincesAndInit() {
      if (addressMode !== 'legacy_v1_api' || !addrProv) return;
      const seq = ++addressReqSeq;
      provCombo.setLoading('-- Đang tải Tỉnh/TP --');
      try {
        const list = await addrProv.getProvinces();
        if (isClosed || seq !== addressReqSeq) return;
        const targetProv = isEditMode && recInit.provinceCode ? recInit.provinceCode : (AddressMod ? AddressMod.DEFAULT_PROVINCE_CODE : 79);
        provCombo.setItems(list, targetProv);
        q('#pd-sg-addr-api-err').style.display = 'none';
        if (targetProv) {
          await loadDistrictsForProvince(
            targetProv,
            isEditMode ? recInit.districtCode : null,
            isEditMode ? recInit.wardCode : null
          );
        }
      } catch (err) {
        if (isClosed || seq !== addressReqSeq) return;
        provCombo.resetDisabled('Lỗi tải Tỉnh/TP');
        q('#pd-sg-addr-api-err').style.display = 'flex';
        q('#pd-sg-addr-api-err-text').textContent = err.message || 'Không tải được Tỉnh/TP.';
      }
    }

    if (addressMode === 'legacy_v1_api') {
      loadProvincesAndInit();
    }

    q('#pd-sg-rec-street').addEventListener('input', updateAddressPreview);

    q('#pd-sg-addr-retry').addEventListener('click', loadProvincesAndInit);
    q('#pd-sg-addr-manual-toggle').addEventListener('click', () => {
      addressMode = 'manual_fallback';
      q('#pd-sg-addr-dropdowns').style.display = 'none';
      q('#pd-sg-addr-manual-wrap').style.display = 'block';
    });

    if (q('#pd-sg-switch-3level')) {
      q('#pd-sg-switch-3level').addEventListener('click', () => {
        addressMode = 'legacy_v1_api';
        q('#pd-sg-addr-legacy-saved').style.display = 'none';
        q('#pd-sg-addr-dropdowns').style.display = 'block';
        loadProvincesAndInit();
      });
    }

    if (q('#pd-sg-clear-btn')) {
      q('#pd-sg-clear-btn').addEventListener('click', () => {
        if (onClear) onClear(draftKey);
        closePopup();
      });
    }

    const allowPartialEl = q('#pd-sg-allow-partial');
    const expReturnWrapEl = q('#pd-sg-expected-return-wrap');
    if (allowPartialEl && expReturnWrapEl) {
      allowPartialEl.addEventListener('change', (e) => {
        if (e.target.checked) {
          expReturnWrapEl.style.display = 'grid';
        } else {
          expReturnWrapEl.style.display = 'none';
          if (q('#pd-sg-exp-ret-qty')) q('#pd-sg-exp-ret-qty').value = '';
          if (q('#pd-sg-exp-ret-text')) q('#pd-sg-exp-ret-text').value = '';
        }
      });
    }

    q('#pd-sg-save-btn').addEventListener('click', async () => {
      if (isSaving) return;
      const errEl = q('#pd-sg-error');
      if (invoiceAmountLoading && invoiceAmountCheck && invoiceAmountCheck.checked) {
        errEl.style.display = 'block';
        errEl.textContent = 'Đang lấy tiền hóa đơn. Vui lòng đợi hoặc bỏ tick để nhập tay.';
        return;
      }

      const gEl = q('#pd-sg-goods-cod');
      const sEl = q('#pd-sg-ship-fee');
      if (gEl.getAttribute('data-invalid') === '1' || sEl.getAttribute('data-invalid') === '1') {
        errEl.style.display = 'block';
        errEl.textContent = 'Số tiền không hợp lệ (chỉ nhập số nguyên không âm).';
        return;
      }

      let recipientPayload;
      if (addressMode === 'sender_snapshot') {
        recipientPayload = {
          name: q('#pd-sg-rec-name').value,
          tel: q('#pd-sg-rec-tel').value,
          address: q('#pd-sg-rec-saved-addr').value,
          fullAddress: q('#pd-sg-rec-saved-addr').value,
          addressSource: 'sender_snapshot',
          sourceCustomerId: resolvedSender ? resolvedSender.customerId : '',
          note: q('#pd-sg-rec-note').value
        };
      } else if (addressMode === 'legacy_saved_text') {
        recipientPayload = {
          name: q('#pd-sg-rec-name').value,
          tel: q('#pd-sg-rec-tel').value,
          address: q('#pd-sg-rec-saved-addr').value,
          fullAddress: q('#pd-sg-rec-saved-addr').value,
          addressSource: 'legacy_saved_text',
          note: q('#pd-sg-rec-note').value
        };
      } else if (addressMode === 'manual_fallback') {
        recipientPayload = {
          name: q('#pd-sg-rec-name').value,
          tel: q('#pd-sg-rec-tel').value,
          address: q('#pd-sg-rec-manual-addr').value,
          fullAddress: q('#pd-sg-rec-manual-addr').value,
          addressSource: 'manual_fallback',
          note: q('#pd-sg-rec-note').value
        };
      } else {
        const pSel = provCombo.getSelected();
        const dSel = distCombo.getSelected();
        const wSel = wardCombo.getSelected();

        recipientPayload = {
          name: q('#pd-sg-rec-name').value,
          tel: q('#pd-sg-rec-tel').value,
          provinceCode: pSel ? Number(pSel.code) : null,
          provinceName: pSel ? pSel.name : '',
          districtCode: dSel ? Number(dSel.code) : null,
          districtName: dSel ? dSel.name : '',
          wardCode: wSel ? Number(wSel.code) : null,
          wardName: wSel ? wSel.name : '',
          streetAddress: q('#pd-sg-rec-street').value,
          isDefaultProvinceOnly: !provinceUserPicked,
          addressSource: 'legacy_v1_api',
          note: q('#pd-sg-rec-note').value
        };
      }

      const allowPartialChecked = Boolean(q('#pd-sg-allow-partial').checked);
      const keepHistorical = Boolean(isRecordMode && !moneyEdited && isHistoricalFeeMode);
      const rawConfig = {
        sender: resolvedSender || (isRecordMode && currentConfig && currentConfig.sender ? currentConfig.sender : null),
        recipient: recipientPayload,
        isRecipientSameAsSender: Boolean(sameAsSenderEl && sameAsSenderEl.checked),
        goodsCod: gEl.value,
        goodsCodSource,
        shippingFee: sEl.value,
        preserveHistoricalFeeMode: keepHistorical,
        payer: keepHistorical ? currentConfig.payer : 'recipient',
        collectionMode: keepHistorical ? currentConfig.collectionMode : 'add_to_cod',
        allowPartialDelivery: allowPartialChecked,
        expectedReturnQty: allowPartialChecked && q('#pd-sg-exp-ret-qty') ? q('#pd-sg-exp-ret-qty').value : null,
        expectedReturnItemText: allowPartialChecked && q('#pd-sg-exp-ret-text') ? q('#pd-sg-exp-ret-text').value : null
      };

      const val = isRecordMode
        ? Domain.validateRecordShippingConfig(rawConfig)
        : Domain.validateShippingConfig(rawConfig);
      if (!val.valid) {
        errEl.style.display = 'block';
        errEl.textContent = val.missingFields.length > 0
          ? `Vui lòng bổ sung: ${val.missingFields.join(', ')}`
          : val.errors.join('; ');
        return;
      }

      errEl.style.display = 'none';
      const saveBtn = q('#pd-sg-save-btn');
      const reasonEl = q('#pd-sg-reason');
      const reasonVal = reasonEl ? reasonEl.value : '';
      isSaving = true;
      if (saveBtn) saveBtn.disabled = true;
      try {
        if (onSave) {
          await onSave(draftKey, val.normalizedConfig, { reason: reasonVal });
        }
        closePopup();
      } catch (err) {
        isSaving = false;
        if (saveBtn) saveBtn.disabled = false;
        errEl.style.display = 'block';
        errEl.textContent = (err && err.message) || 'Không thể lưu thông tin giao SG.';
      }
    });
  }

  return {
    formatAge,
    formatDateShort,
    showToast,
    handleCurrencyInput,
    createController,
    openShippingModal
  };
});
