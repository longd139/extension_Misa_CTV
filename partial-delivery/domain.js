// partial-delivery/domain.js
// Pure domain logic for "Giao 1 phần" (Partial Delivery) tracking.
// Distinguishes two independent axes:
// 1. MISA invoice status: active_unverified | active | cancel_pending_verification | cancelled | unknown
// 2. Physical goods obligation/custody: unknown | not_dispatched_at_shop | dispatched | resolved

(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.PartialDeliveryDomain = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const SCHEMA_VERSION = 3;
  const SUPPORTED_BACKUP_VERSIONS = [1, 2, 3];

  const MISA_STATUS = Object.freeze({
    ACTIVE: 'active',
    ACTIVE_UNVERIFIED: 'active_unverified',
    CANCEL_PENDING_VERIFICATION: 'cancel_pending_verification',
    CANCELLED: 'cancelled',
    UNKNOWN: 'unknown'
  });

  const GOODS_CUSTODY = Object.freeze({
    UNKNOWN: 'unknown',
    NOT_DISPATCHED_AT_SHOP: 'not_dispatched_at_shop',
    DISPATCHED: 'dispatched'
  });

  const HANDOVER_STATUS = Object.freeze({
    WAITING: 'waiting',
    HANDED_OVER: 'handed_over',
    UNKNOWN: 'unknown'
  });

  const SHIFT_STATUS = Object.freeze({
    OPEN: 'open',
    COMPLETED: 'completed',
    VOIDED: 'voided'
  });

  const EVENT_TYPES = Object.freeze({
    CREATE_TRACKING: 'CREATE_TRACKING',
    REPORT_OUTCOME: 'REPORT_OUTCOME',
    MARK_ALL_ACCEPTED: 'MARK_ALL_ACCEPTED',
    RECEIVE_RETURN: 'RECEIVE_RETURN',
    CONFIRM_RESTOCK: 'CONFIRM_RESTOCK',
    ADJUST_QUANTITIES: 'ADJUST_QUANTITIES',
    RECONCILE_MISMATCH: 'RECONCILE_MISMATCH',
    RECONCILE_CHECK: 'RECONCILE_CHECK',
    CANCEL_REQUEST_OBSERVED: 'CANCEL_REQUEST_OBSERVED',
    CANCEL_CONFIRMED: 'CANCEL_CONFIRMED',
    GOODS_CUSTODY_CONFIRMED: 'GOODS_CUSTODY_CONFIRMED',
    UPDATE_RECIPIENT: 'UPDATE_RECIPIENT',
    UPDATE_SHIPPING_INFO: 'UPDATE_SHIPPING_INFO',
    HANDOVER_BATCH: 'HANDOVER_BATCH',
    UNDO_HANDOVER: 'UNDO_HANDOVER',
    COMPLETE_DELIVERY_SHIFT: 'COMPLETE_DELIVERY_SHIFT',
    VOID_DELIVERY_SHIFT: 'VOID_DELIVERY_SHIFT',
    SHOP_EXCHANGE_RECORDED: 'SHOP_EXCHANGE_RECORDED',
    MISA_AMENDMENT_VERIFIED: 'MISA_AMENDMENT_VERIFIED',
    MISA_REFRESH_SYNCED: 'MISA_REFRESH_SYNCED'
  });

  const FILTER_KEYS = Object.freeze({
    AWAITING_HANDOVER: 'awaiting_handover',
    IN_DELIVERY: 'in_delivery',
    UNRESOLVED: 'unresolved',
    AWAITING_RETURN: 'awaiting_return',
    DELIVERY_SUMMARY: 'delivery_summary',
    COMPLETED: 'completed',
    CANCELLED: 'cancelled'
  });

  const VALID_FILTER_SET = new Set(Object.values(FILTER_KEYS).concat(['all']));

  function normalizeFilterKey(filterKey) {
    if (!filterKey || filterKey === 'active_processing' || filterKey === 'awaiting_restock') {
      return FILTER_KEYS.AWAITING_HANDOVER;
    }
    return VALID_FILTER_SET.has(filterKey) ? filterKey : FILTER_KEYS.AWAITING_HANDOVER;
  }

  function createId(prefix) {
    const p = prefix || 'id';
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return `${p}_${crypto.randomUUID()}`;
    }
    return `${p}_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  }

  function escapeHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function escapeCsvCell(value) {
    if (value === null || value === undefined) return '""';
    let str = String(value);
    if (/^[=+\-@\t\r]/.test(str)) {
      str = `'${str}`;
    }
    return `"${str.replace(/"/g, '""')}"`;
  }

  function assertValidReason(reason, label) {
    const clean = String(reason === null || reason === undefined ? '' : reason).trim();
    if (clean.length < 1) {
      throw new Error(`${label || 'Lý do'} không được để trống (tối thiểu 1 ký tự).`);
    }
    return clean;
  }

  function formatVndInput(value) {
    if (value === null || value === undefined || value === '') return '';
    const num = typeof value === 'number' ? value : parseVndAmount(value);
    if (!Number.isSafeInteger(num) || num < 0) return '';
    return String(num).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  }

  function parseVndAmount(input) {
    if (typeof input === 'number') {
      if (!Number.isFinite(input) || !Number.isSafeInteger(input) || input < 0) {
        throw new Error(`Số tiền VND không hợp lệ (${input}).`);
      }
      return input;
    }
    const raw = String(input === null || input === undefined ? '' : input).trim();
    if (!raw) {
      throw new Error('Vui lòng nhập số tiền VND (có thể nhập 0).');
    }
    // Accept digits with thousand separators (. or ,) like "60.000" or "1.000.000" or plain digits
    if (!/^\d{1,3}(?:\.\d{3})*$|^\d{1,3}(?:,\d{3})*$|^\d+$/.test(raw)) {
      throw new Error(`Định dạng số tiền VND không hợp lệ: "${raw}".`);
    }
    const digits = raw.replace(/[.,]/g, '');
    if (digits.length > 15) {
      throw new Error(`Số tiền vượt quá giới hạn an toàn: "${raw}".`);
    }
    const num = Number(digits);
    if (!Number.isFinite(num) || !Number.isSafeInteger(num) || num < 0) {
      throw new Error(`Số tiền vượt quá giới hạn hoặc không hợp lệ: "${raw}".`);
    }
    return num;
  }

  function computeShippingTotals({ goodsCod, shippingFee, payer, collectionMode }) {
    const g = parseVndAmount(goodsCod);
    const s = parseVndAmount(shippingFee);
    const validPayer = payer === 'sender_shop' ? 'sender_shop' : 'recipient';
    const validMode = collectionMode === 'collect_separately' ? 'collect_separately' : 'add_to_cod';

    const totalCod = validPayer === 'recipient' && validMode === 'add_to_cod' ? g + s : g;
    if (!Number.isSafeInteger(totalCod)) {
      throw new Error('Tổng COD vượt quá giới hạn số nguyên an toàn.');
    }
    const separateShippingFee = validPayer === 'recipient' && validMode === 'collect_separately' ? s : 0;

    return {
      goodsCod: g,
      shippingFee: s,
      payer: validPayer,
      collectionMode: validPayer === 'recipient' ? validMode : 'not_applicable',
      totalCod,
      separateShippingFee
    };
  }

  function isRecipientComplete(recipient) {
    if (!recipient || typeof recipient !== 'object') return false;
    const name = String(recipient.name || '').trim();
    const tel = String(recipient.tel || '').trim();
    const addr = String(recipient.fullAddress || recipient.address || '').trim();
    if (!name || !tel || !addr) return false;
    if (recipient.addressSource === 'legacy_v1_api') {
      return Boolean(
        Number.isInteger(Number(recipient.provinceCode)) && Number(recipient.provinceCode) > 0 &&
        Number.isInteger(Number(recipient.districtCode)) && Number(recipient.districtCode) > 0 &&
        Number.isInteger(Number(recipient.wardCode)) && Number(recipient.wardCode) > 0 &&
        String(recipient.streetAddress || '').trim()
      );
    }
    return true;
  }

  function normalizeOptionalRecipient(recipient) {
    if (!recipient || typeof recipient !== 'object') {
      return { valid: true, errors: [], recipient: null };
    }
    const rName = String(recipient.name || '').trim();
    const rTel = recipient.tel !== undefined && recipient.tel !== null ? String(recipient.tel).trim() : '';
    const street = String(recipient.streetAddress || '').trim();
    const note = String(recipient.note || '').trim();
    const rawAddr = String(recipient.fullAddress || recipient.address || '').trim();

    const pCode = recipient.provinceCode ? Number(recipient.provinceCode) : null;
    const pName = String(recipient.provinceName || '').trim();
    const dCode = recipient.districtCode ? Number(recipient.districtCode) : null;
    const dName = String(recipient.districtName || '').trim();
    const wCode = recipient.wardCode ? Number(recipient.wardCode) : null;
    const wName = String(recipient.wardName || '').trim();

    // Validate parent-child consistency if partial codes are provided
    const errors = [];
    if (dCode && !pCode) errors.push('Đã chọn Quận/Huyện nhưng thiếu Tỉnh/TP.');
    if (wCode && !dCode) errors.push('Đã chọn Phường/Xã nhưng thiếu Quận/Huyện.');
    if (errors.length > 0) {
      return { valid: false, errors, recipient: null };
    }

    const hasAnyRealContent = Boolean(rName || rTel || street || rawAddr || note || dCode || wCode || (pCode && !recipient.isDefaultProvinceOnly));
    if (!hasAnyRealContent) {
      return { valid: true, errors: [], recipient: null };
    }

    const addressSource = recipient.addressSource || (pCode ? 'legacy_v1_api' : (rawAddr ? 'legacy_saved_text' : 'manual_fallback'));

    if (addressSource === 'sender_snapshot' || addressSource === 'manual_fallback' || addressSource === 'legacy_saved_text') {
      const fullAddress = rawAddr || street;
      return {
        valid: true,
        errors: [],
        recipient: {
          name: rName,
          tel: rTel,
          address: fullAddress,
          fullAddress,
          streetAddress: street,
          addressSource,
          sourceCustomerId: recipient.sourceCustomerId ? String(recipient.sourceCustomerId).trim() : '',
          datasetVersion: recipient.datasetVersion || null,
          note
        }
      };
    }

    // Legacy v1 dropdown mode (may be partial, e.g. only province+district without ward/street)
    const fullAddress = [street, wName, dName, pName].filter(Boolean).join(', ');
    return {
      valid: true,
      errors: [],
      recipient: {
        name: rName,
        tel: rTel,
        address: fullAddress,
        fullAddress,
        streetAddress: street,
        provinceCode: pCode || null,
        provinceName: pName,
        districtCode: dCode || null,
        districtName: dName,
        wardCode: wCode || null,
        wardName: wName,
        addressSource: 'legacy_v1_api',
        datasetVersion: 'legacy_pre_2025_07',
        note
      }
    };
  }

  function validateShippingConfigInternal(config, options = {}) {
    const { allowUndeclaredCod = false } = options;
    if (!config || typeof config !== 'object') {
      return { valid: false, missingFields: ['Cấu hình giao SG'], errors: ['Thiếu thông tin giao SG.'] };
    }
    const missingFields = [];
    const errors = [];

    const sender = config.sender && typeof config.sender === 'object' ? config.sender : null;
    const sCustomerId = sender && sender.customerId ? String(sender.customerId).trim() : '';
    const sName = sender ? String(sender.name || '').trim() : '';
    const sTel = sender ? String(sender.tel || '').trim() : '';
    const sAddr = sender ? String(sender.address || '').trim() : '';

    const normalizedSender = (sCustomerId || sName || sTel || sAddr)
      ? {
          source: (sender && sender.source) || 'pos_customer',
          customerId: sCustomerId,
          name: sName,
          tel: sTel,
          address: sAddr
        }
      : null;

    const recNorm = normalizeOptionalRecipient(config.recipient);
    if (!recNorm.valid) {
      errors.push(...recNorm.errors);
    }

    const allowPartial = typeof config.allowPartialDelivery === 'boolean' ? config.allowPartialDelivery : false;

    let expectedReturnQty = null;
    let expectedReturnItemText = null;
    if (allowPartial) {
      if (config.expectedReturnQty !== null && config.expectedReturnQty !== undefined && String(config.expectedReturnQty).trim() !== '') {
        const rawQty = typeof config.expectedReturnQty === 'number'
          ? config.expectedReturnQty
          : Number(String(config.expectedReturnQty).trim());
        if (!Number.isFinite(rawQty) || !Number.isSafeInteger(rawQty) || rawQty < 0) {
          errors.push('Số lượng hàng dự kiến hoàn về phải là số nguyên không âm.');
        } else {
          expectedReturnQty = rawQty;
        }
      }
      if (config.expectedReturnItemText !== null && config.expectedReturnItemText !== undefined) {
        const cleanText = String(config.expectedReturnItemText).trim();
        expectedReturnItemText = cleanText.length > 0 ? cleanText : null;
      }
    }

    // New simplified form always normalizes to recipient / add_to_cod (totalCod = goodsCod + shippingFee)
    const payer = config.preserveHistoricalFeeMode && config.payer === 'sender_shop' ? 'sender_shop' : 'recipient';
    const collectionMode = config.preserveHistoricalFeeMode && config.collectionMode === 'collect_separately' ? 'collect_separately' : 'add_to_cod';

    const hasGoods = config.goodsCod !== null && config.goodsCod !== undefined && String(config.goodsCod).trim() !== '';
    const hasShip = config.shippingFee !== null && config.shippingFee !== undefined && String(config.shippingFee).trim() !== '';

    let totals = null;
    if (allowUndeclaredCod && !hasGoods && !hasShip) {
      totals = {
        goodsCod: null,
        shippingFee: null,
        payer: 'recipient',
        collectionMode: 'add_to_cod',
        totalCod: null,
        separateShippingFee: 0
      };
    } else if (allowUndeclaredCod && hasGoods !== hasShip) {
      errors.push('Vui lòng nhập đủ cả Tiền hàng cần thu hộ và Phí ship (có thể nhập 0) trước khi lưu thay đổi tiền.');
    } else {
      try {
        totals = computeShippingTotals({
          goodsCod: config.goodsCod,
          shippingFee: config.shippingFee,
          payer,
          collectionMode
        });
      } catch (err) {
        errors.push(err.message);
      }
    }

    if (missingFields.length > 0 || errors.length > 0) {
      return { valid: false, missingFields, errors };
    }

    return {
      valid: true,
      missingFields: [],
      errors: [],
      normalizedConfig: {
        schemaVersion: 2,
        sender: normalizedSender,
        recipient: recNorm.recipient,
        isRecipientSameAsSender: Boolean(
          config.isRecipientSameAsSender &&
          recNorm.recipient &&
          normalizedSender
        ),
        goodsCod: totals.goodsCod,
        goodsCodSource: String(config.goodsCodSource || 'manual'),
        shippingFee: totals.shippingFee,
        payer: totals.payer,
        collectionMode: totals.collectionMode,
        totalCod: totals.totalCod,
        separateShippingFee: totals.separateShippingFee,
        allowPartialDelivery: allowPartial,
        expectedReturnQty,
        expectedReturnItemText
      }
    };
  }

  function validateShippingConfig(config) {
    return validateShippingConfigInternal(config, { allowUndeclaredCod: false });
  }

  function validateRecordShippingConfig(config) {
    return validateShippingConfigInternal(config, { allowUndeclaredCod: true });
  }

  function assertValidTenant(tenant) {
    if (!tenant || typeof tenant !== 'object') {
      throw new Error('Thiếu thông tin tenant (companyCode, branchId).');
    }
    const companyCode = String(tenant.companyCode || '').trim();
    const branchId = String(tenant.branchId || '').trim();
    if (!companyCode || !branchId) {
      throw new Error('companyCode và branchId không được để trống.');
    }
    return { companyCode, branchId };
  }

  function buildRecordKey({ companyCode, branchId, refId }) {
    const c = String(companyCode || '').trim();
    const b = String(branchId || '').trim();
    const r = String(refId || '').trim();
    if (!c || !b || !r) {
      throw new Error('Không thể tạo khóa hồ sơ: thiếu companyCode, branchId hoặc RefID.');
    }
    return `${c}::${b}::${r}`;
  }

  function assertNonNegativeInteger(val, label) {
    if (typeof val !== 'number' || !Number.isFinite(val)) {
      throw new Error(`${label} phải là số hữu hạn.`);
    }
    if (!Number.isInteger(val)) {
      throw new Error(`${label}: chưa hỗ trợ số lượng lẻ (${val}); chỉ hỗ trợ số nguyên.`);
    }
    if (val < 0) {
      throw new Error(`${label} không được âm (${val}).`);
    }
  }

  function assertLineInvariants(line) {
    const labelPrefix = `Dòng ${line.skuCode || line.lineId}`;
    assertNonNegativeInteger(line.sentQty, `${labelPrefix} - sentQty`);
    assertNonNegativeInteger(line.acceptedQty, `${labelPrefix} - acceptedQty`);
    assertNonNegativeInteger(line.returnExpectedQty, `${labelPrefix} - returnExpectedQty`);
    assertNonNegativeInteger(line.receivedQty, `${labelPrefix} - receivedQty`);
    assertNonNegativeInteger(line.restockedQty, `${labelPrefix} - restockedQty`);

    if (line.acceptedQty + line.returnExpectedQty > line.sentQty) {
      throw new Error(
        `${labelPrefix}: Tổng khách nhận (${line.acceptedQty}) + cần trả (${line.returnExpectedQty}) vượt quá số gửi (${line.sentQty}).`
      );
    }
    if (line.receivedQty > line.returnExpectedQty) {
      throw new Error(
        `${labelPrefix}: Số đã nhận (${line.receivedQty}) không được vượt quá số cần trả (${line.returnExpectedQty}).`
      );
    }
    if (line.restockedQty > line.receivedQty) {
      throw new Error(
        `${labelPrefix}: Số đã nhập kho (${line.restockedQty}) không được vượt quá số đã nhận (${line.receivedQty}).`
      );
    }
  }

  function computeLineDerived(line) {
    const unresolvedQty = line.sentQty - line.acceptedQty - line.returnExpectedQty;
    const outstandingReturnQty = line.returnExpectedQty - line.receivedQty;
    const pendingRestockQty = line.receivedQty - line.restockedQty;
    return {
      unresolvedQty,
      outstandingReturnQty,
      pendingRestockQty
    };
  }

  function getMisaStatus(record) {
    if (!record || !record.misaStatus) return MISA_STATUS.ACTIVE_UNVERIFIED;
    return record.misaStatus;
  }

  function getGoodsCustody(record) {
    if (!record || !record.goodsCustody) return GOODS_CUSTODY.UNKNOWN;
    return record.goodsCustody;
  }

  function hasHandoverEvidence(record) {
    if (!record || typeof record !== 'object') return false;
    return Boolean(record.handedOverAt || record.handoverBatchId);
  }

  function hasOutcomeEvidence(record) {
    if (!record || !Array.isArray(record.lines)) return false;
    return record.lines.some(
      (l) =>
        Number(l && l.acceptedQty) > 0 ||
        Number(l && l.returnExpectedQty) > 0 ||
        Number(l && l.receivedQty) > 0 ||
        Number(l && l.restockedQty) > 0
    );
  }

  function getHandoverStatus(record) {
    if (!record || typeof record !== 'object') return HANDOVER_STATUS.UNKNOWN;
    if (record.handoverStatus === HANDOVER_STATUS.HANDED_OVER || hasHandoverEvidence(record)) {
      return HANDOVER_STATUS.HANDED_OVER;
    }
    if (record.handoverStatus === HANDOVER_STATUS.WAITING) {
      return HANDOVER_STATUS.WAITING;
    }
    // Missing or 'unknown' handoverStatus without handover/outcome evidence:
    // derive as 'waiting' so un-handed-over active records appear in Chờ bàn giao.
    if (!hasOutcomeEvidence(record)) {
      return HANDOVER_STATUS.WAITING;
    }
    return HANDOVER_STATUS.UNKNOWN;
  }

  function computeRecordSummary(record) {
    let totalSentQty = 0;
    let totalAcceptedQty = 0;
    let totalReturnExpectedQty = 0;
    let totalReceivedQty = 0;
    let totalRestockedQty = 0;
    let totalUnresolvedQty = 0;
    let totalOutstandingReturnQty = 0;
    let totalPendingRestockQty = 0;

    for (const line of record.lines || []) {
      const d = computeLineDerived(line);
      totalSentQty += line.sentQty;
      totalAcceptedQty += line.acceptedQty;
      totalReturnExpectedQty += line.returnExpectedQty;
      totalReceivedQty += line.receivedQty;
      totalRestockedQty += line.restockedQty;
      totalUnresolvedQty += d.unresolvedQty;
      totalOutstandingReturnQty += d.outstandingReturnQty;
      totalPendingRestockQty += d.pendingRestockQty;
    }

    const misaStatus = getMisaStatus(record);
    const goodsCustody = getGoodsCustody(record);
    const handoverStatus = getHandoverStatus(record);
    const isCancelled = misaStatus === MISA_STATUS.CANCELLED;
    const isCancelPending = misaStatus === MISA_STATUS.CANCEL_PENDING_VERIFICATION;
    const isNotDispatchedArchived = goodsCustody === GOODS_CUSTODY.NOT_DISPATCHED_AT_SHOP && Boolean(record.archived);

    // Cancelled on MISA is terminal: excluded from all active/delivery/return queues.
    // Restock is manual on MISA and NEVER blocks completion.
    const hasUnresolved = !isCancelled && !isNotDispatchedArchived && totalUnresolvedQty > 0;
    const hasAwaitingReturn = !isCancelled && !isNotDispatchedArchived && totalOutstandingReturnQty > 0;
    const hasAwaitingRestock = false;
    const cancelledNeedsCustodyDecision = false;

    const isCompleted =
      !isCancelled &&
      (isNotDispatchedArchived || (!hasUnresolved && !hasAwaitingReturn)) &&
      !record.needsReconciliation &&
      (record.lines || []).length > 0;

    const isActualPartial = totalAcceptedQty > 0 && totalReturnExpectedQty > 0;
    const isActiveProcessing = !isCancelled && !isCompleted;
    const isAwaitingHandover = handoverStatus === HANDOVER_STATUS.WAITING && !isCancelled && !isCancelPending && !isCompleted;
    const isInDelivery = handoverStatus === HANDOVER_STATUS.HANDED_OVER && !isCancelled && !isCompleted && hasUnresolved;

    return {
      misaStatus,
      goodsCustody,
      handoverStatus,
      isCancelled,
      isCancelPending,
      isNotDispatchedArchived,
      cancelledNeedsCustodyDecision,
      isActualPartial,
      isActiveProcessing,
      isAwaitingHandover,
      isInDelivery,
      totalSentQty,
      totalAcceptedQty,
      totalReturnExpectedQty,
      totalReceivedQty,
      totalRestockedQty,
      totalUnresolvedQty,
      totalOutstandingReturnQty,
      totalPendingRestockQty,
      hasUnresolved,
      hasAwaitingReturn,
      hasAwaitingRestock,
      isCompleted
    };
  }

  function matchesFilter(record, filterKey) {
    const normalized = normalizeFilterKey(filterKey);
    const s = computeRecordSummary(record);
    switch (normalized) {
      case FILTER_KEYS.AWAITING_HANDOVER:
        return s.isAwaitingHandover;
      case FILTER_KEYS.IN_DELIVERY:
        return s.isInDelivery;
      case FILTER_KEYS.UNRESOLVED:
        return s.hasUnresolved;
      case FILTER_KEYS.AWAITING_RETURN:
        return s.hasAwaitingReturn;
      case FILTER_KEYS.CANCELLED:
        return s.isCancelled || s.isCancelPending;
      case FILTER_KEYS.COMPLETED:
        return s.isCompleted;
      default:
        return true;
    }
  }

  function computeFilterCounts(records) {
    const counts = {
      [FILTER_KEYS.AWAITING_HANDOVER]: { records: 0, items: 0 },
      [FILTER_KEYS.IN_DELIVERY]: { records: 0, items: 0 },
      [FILTER_KEYS.UNRESOLVED]: { records: 0, items: 0 },
      [FILTER_KEYS.AWAITING_RETURN]: { records: 0, items: 0 },
      [FILTER_KEYS.CANCELLED]: { records: 0, items: 0 },
      [FILTER_KEYS.COMPLETED]: { records: 0, items: 0 },
      incompleteTotal: 0,
      menuBadgeCount: 0,
      cancelledWithPendingGoodsCount: 0
    };

    for (const r of records || []) {
      const s = computeRecordSummary(r);
      if (s.isAwaitingHandover) {
        counts[FILTER_KEYS.AWAITING_HANDOVER].records += 1;
        counts[FILTER_KEYS.AWAITING_HANDOVER].items += s.totalSentQty;
      }
      if (s.isInDelivery) {
        counts[FILTER_KEYS.IN_DELIVERY].records += 1;
        counts[FILTER_KEYS.IN_DELIVERY].items += s.totalUnresolvedQty;
      }
      if (s.hasUnresolved) {
        counts[FILTER_KEYS.UNRESOLVED].records += 1;
        counts[FILTER_KEYS.UNRESOLVED].items += s.totalUnresolvedQty;
      }
      if (s.hasAwaitingReturn) {
        counts[FILTER_KEYS.AWAITING_RETURN].records += 1;
        counts[FILTER_KEYS.AWAITING_RETURN].items += s.totalOutstandingReturnQty;
      }
      if (s.isCancelled || s.isCancelPending) {
        counts[FILTER_KEYS.CANCELLED].records += 1;
        counts[FILTER_KEYS.CANCELLED].items += s.totalSentQty;
      }
      if (s.isCompleted) {
        counts[FILTER_KEYS.COMPLETED].records += 1;
        counts[FILTER_KEYS.COMPLETED].items += s.totalSentQty;
      } else {
        counts.incompleteTotal += 1;
        if (!s.isCancelled) {
          // Menu badge counts active/pending records (including cancel_pending_verification),
          // excluding confirmed cancelled, completed, and archived records.
          counts.menuBadgeCount += 1;
        }
      }
    }

    return counts;
  }

  function normalizeActor(actor) {
    if (!actor || typeof actor !== 'object') {
      throw new Error('Thiếu thông tin người thao tác (actor).');
    }
    const name = String(actor.name || '').trim();
    if (!name) {
      throw new Error('Vui lòng nhập tên người thao tác.');
    }
    return {
      name,
      userId: actor.userId ? String(actor.userId).trim() : '',
      source: actor.source === 'misa_session' ? 'misa_session' : 'manual_input'
    };
  }

  function extractMisaReadStatus(data, rawFooter) {
    const f = rawFooter && typeof rawFooter === 'object' ? rawFooter : {};
    const d = data && typeof data === 'object' ? data : {};
    const rawPs = f.PaymentStatus !== undefined ? f.PaymentStatus : d.PaymentStatus;
    const paymentStatus = rawPs !== undefined && rawPs !== null && rawPs !== '' && Number.isFinite(Number(rawPs))
      ? Number(rawPs)
      : null;
    const cancelReason = String(f.CancelReson || f.CancelReason || d.CancelReson || d.CancelReason || '').trim();
    const cancelDate = String(f.CancelDate || d.CancelDate || '').trim();
    // Verified on SAInvoice/getdetail (backendg1): PaymentStatus === 4 indicates cancelled on MISA,
    // even when CanceledSaveBill === false and SAInvoiceDetails still contains lines.
    const isMisaCancelled = paymentStatus === 4;
    return {
      paymentStatus,
      isMisaCancelled,
      cancelReason,
      cancelDate
    };
  }

  function unwrapMisaInvoiceData(input) {
    let data = input;
    for (let i = 0; i < 4; i++) {
      if (typeof data === 'string') {
        try { data = JSON.parse(data); } catch (_) { throw new Error('Dữ liệu chi tiết hóa đơn chưa hợp lệ.'); }
      } else if (Array.isArray(data)) {
        if (data.length !== 1) throw new Error('Chi tiết hóa đơn chưa sẵn sàng hoặc có nhiều hóa đơn.');
        data = data[0];
      } else if (data && typeof data === 'object' && Object.prototype.hasOwnProperty.call(data, 'Success')) {
        if (data.Success !== true || !data.Data) throw new Error('MISA chưa trả về chi tiết hóa đơn thành công.');
        data = data.Data;
      } else break;
    }
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Chi tiết hóa đơn chưa sẵn sàng.');
    return data;
  }

  function normalizeMisaInvoiceData(data) {
    data = unwrapMisaInvoiceData(data);
    if (!data || typeof data !== 'object') {
      throw new Error('Dữ liệu hóa đơn không hợp lệ.');
    }

    const rawFooter = Array.isArray(data.FooterSAInvoiceDetail)
      ? (data.FooterSAInvoiceDetail[0] || {})
      : (data.FooterSAInvoiceDetail || data.footer || data);

    const rawDetails = Array.isArray(data.SAInvoiceDetails)
      ? data.SAInvoiceDetails
      : (Array.isArray(data.details) ? data.details : []);

    const refId = String(rawFooter.RefID || data.RefID || data.refId || '').trim();
    const refNo = String(rawFooter.RefNo || data.RefNo || data.refNo || '').trim();
    const branchId = String(rawFooter.BranchID || data.BranchID || data.branchId || '').trim();
    const statusInfo = extractMisaReadStatus(data, rawFooter);

    if (!refId) {
      throw new Error('Hóa đơn thiếu RefID.');
    }
    if (!statusInfo.isMisaCancelled && (!Array.isArray(rawDetails) || rawDetails.length === 0)) {
      throw new Error('Hóa đơn không có dòng sản phẩm nào.');
    }

    let missingDetailId = false;
    const lines = rawDetails.map((item, idx) => {
      const refDetailId = item.RefDetailID ? String(item.RefDetailID).trim() : '';
      if (!refDetailId) missingDetailId = true;
      const lineId = refDetailId || `row-${idx}`;
      const qty = Number(item.Quantity !== undefined ? item.Quantity : item.sentQty);
      const rawLineTotal = item.TotalAmount ?? item.totalAmount;
      assertNonNegativeInteger(qty, `Số lượng dòng ${idx + 1} (${item.SKUCode || lineId})`);
      if (qty === 0) {
        throw new Error(`Dòng ${idx + 1} (${item.SKUCode || lineId}) có số lượng bằng 0.`);
      }

      return {
        lineId,
        refDetailId: refDetailId || null,
        sortOrder: Number.isFinite(Number(item.SortOrder)) ? Number(item.SortOrder) : idx + 1,
        inventoryItemId: item.InventoryItemID ? String(item.InventoryItemID).trim() : '',
        skuCode: String(item.SKUCode || item.skuCode || '').trim(),
        itemName: String(item.InventoryItemName || item.itemName || '').trim(),
        unitName: String(item.UnitName || item.unitName || '').trim(),
        unitPrice: Number(item.UnitPrice || item.unitPrice || 0) || 0,
        totalAmount: Number(rawLineTotal ?? 0) || 0,
        invoiceValueKnown: rawLineTotal !== null && rawLineTotal !== undefined && typeof rawLineTotal !== 'boolean' &&
          String(rawLineTotal).trim() !== '' && Number.isFinite(Number(rawLineTotal)) && Number(rawLineTotal) >= 0,
        sentQty: qty,
        acceptedQty: 0,
        returnExpectedQty: 0,
        receivedQty: 0,
        restockedQty: 0
      };
    });

    return {
      refId,
      refNo: refNo || refId.slice(0, 8),
      branchId,
      refDate: String(rawFooter.RefDate || rawFooter.CreateInvoiceDate || data.refDate || ''),
      customerId: String(rawFooter.CustomerID || data.CustomerID || data.customerId || '').trim(),
      customerName: String(rawFooter.CustomerName || data.customerName || '').trim(),
      customerCode: String(rawFooter.CustomerCode || data.customerCode || '').trim(),
      customerTel: String(rawFooter.Tel || data.customerTel || '').trim(),
      cashier: String(rawFooter.Cashier || data.cashier || '').trim(),
      employeeName: String(rawFooter.EmployeeName || data.employeeName || '').trim(),
      totalAmount: Number(rawFooter.TotalAmount || data.totalAmount || 0) || 0,
      editVersion: rawFooter.EditVersion !== undefined ? rawFooter.EditVersion : null,
      paymentStatus: statusInfo.paymentStatus,
      isMisaCancelled: statusInfo.isMisaCancelled,
      cancelReason: statusInfo.cancelReason,
      cancelDate: statusInfo.cancelDate,
      missingDetailId,
      lines
    };
  }

  function cloneRecord(record) {
    return JSON.parse(JSON.stringify(record));
  }

  function createTrackingRecord({ invoiceData, tenant, actor, operationId, eventId, now, source, shippingConfig }) {
    const validTenant = assertValidTenant(tenant);
    const validActor = normalizeActor(actor);
    const snapshot = normalizeMisaInvoiceData(invoiceData);

    if (snapshot.branchId && snapshot.branchId !== validTenant.branchId) {
      throw new Error(
        `Sai chi nhánh: hóa đơn thuộc branch ${snapshot.branchId}, phiên hiện tại là ${validTenant.branchId}.`
      );
    }

    const ts = now || new Date().toISOString();
    const recordKey = buildRecordKey({
      companyCode: validTenant.companyCode,
      branchId: validTenant.branchId,
      refId: snapshot.refId
    });

    const record = {
      schemaVersion: SCHEMA_VERSION,
      recordKey,
      companyCode: validTenant.companyCode,
      branchId: validTenant.branchId,
      refId: snapshot.refId,
      refNo: snapshot.refNo,
      refDate: snapshot.refDate,
      customerId: snapshot.customerId,
      customerName: snapshot.customerName,
      customerCode: snapshot.customerCode,
      customerTel: snapshot.customerTel,
      cashier: snapshot.cashier,
      employeeName: snapshot.employeeName,
      totalAmount: snapshot.totalAmount,
      editVersion: snapshot.editVersion,
      source: source || 'manual_invoice_lookup',
      shippingConfig: shippingConfig ? JSON.parse(JSON.stringify(shippingConfig)) : null,
      misaStatus: MISA_STATUS.ACTIVE,
      goodsCustody: GOODS_CUSTODY.UNKNOWN,
      handoverStatus: HANDOVER_STATUS.WAITING,
      handedOverAt: null,
      handoverBatchId: null,
      handoverActor: null,
      archived: false,
      needsReconciliation: Boolean(snapshot.missingDetailId),
      reconciliationReason: snapshot.missingDetailId ? 'Thiếu RefDetailID từ dữ liệu hóa đơn' : '',
      revision: 1,
      createdAt: ts,
      updatedAt: ts,
      lines: snapshot.lines.map(l => ({ ...l }))
    };

    record.lines.forEach(assertLineInvariants);

    const event = {
      eventId: eventId || createId('evt'),
      operationId: operationId || createId('op'),
      recordKey,
      type: EVENT_TYPES.CREATE_TRACKING,
      actor: validActor,
      timestamp: ts,
      revisionBefore: 0,
      revisionAfter: 1,
      payload: {
        refNo: record.refNo,
        refId: record.refId,
        source: record.source,
        lineCount: record.lines.length
      }
    };

    return { record, event };
  }

  function assertNotCancelledTerminal(record) {
    if (getMisaStatus(record) === MISA_STATUS.CANCELLED) {
      throw new Error('Hóa đơn đã hủy, chỉ xem lịch sử.');
    }
  }

  function handoverRecordToShipper({ record, batchId, handedOverAt, actor, operationId, eventId }) {
    const validActor = normalizeActor(actor);
    assertNotCancelledTerminal(record);
    const status = getMisaStatus(record);
    if (status === MISA_STATUS.CANCEL_PENDING_VERIFICATION) {
      throw new Error(`Hóa đơn ${record.refNo} đang chờ xác minh hủy, không thể bàn giao.`);
    }
    const summary = computeRecordSummary(record);
    if (summary.isCompleted) {
      throw new Error(`Hóa đơn ${record.refNo} đã hoàn tất/đóng, không thể bàn giao.`);
    }
    if (getHandoverStatus(record) === HANDOVER_STATUS.HANDED_OVER) {
      throw new Error(`Hóa đơn ${record.refNo} đã được bàn giao trước đó (${record.handoverBatchId || ''}).`);
    }

    const next = cloneRecord(record);
    const ts = handedOverAt || new Date().toISOString();
    const revBefore = next.revision;
    next.handoverStatus = HANDOVER_STATUS.HANDED_OVER;
    next.handedOverAt = ts;
    next.handoverBatchId = batchId || createId('batch_hg');
    next.handoverActor = validActor;
    const sc = next.shippingConfig || null;
    next.handoverCodSnapshot =
      sc && sc.totalCod !== null && sc.totalCod !== undefined && Number.isFinite(Number(sc.totalCod))
        ? Number(sc.totalCod)
        : null;
    next.revision += 1;
    next.updatedAt = ts;

    const event = {
      eventId: eventId || createId('evt'),
      operationId: operationId || createId('op'),
      recordKey: next.recordKey,
      type: EVENT_TYPES.HANDOVER_BATCH,
      actor: validActor,
      timestamp: ts,
      revisionBefore: revBefore,
      revisionAfter: next.revision,
      payload: {
        batchId: next.handoverBatchId,
        handedOverAt: ts,
        totalCod: next.handoverCodSnapshot
      }
    };

    return { record: next, event };
  }

  function undoHandover({ record, reason, actor, operationId, eventId, now }) {
    const validActor = normalizeActor(actor);
    assertNotCancelledTerminal(record);
    const cleanReason = assertValidReason(reason, 'Lý do hoàn tác bàn giao');
    if (getHandoverStatus(record) !== HANDOVER_STATUS.HANDED_OVER) {
      throw new Error(`Hóa đơn ${record.refNo} chưa ở trạng thái Đã bàn giao.`);
    }
    for (const l of record.lines || []) {
      if (l.acceptedQty > 0 || l.returnExpectedQty > 0 || l.receivedQty > 0 || l.restockedQty > 0) {
        throw new Error(
          `Không thể hoàn tác bàn giao hóa đơn ${record.refNo} vì đã có dữ liệu giao/trả/nhập kho ở dòng ${l.skuCode || l.lineId}. Vui lòng dùng Sửa sai.`
        );
      }
    }

    const next = cloneRecord(record);
    const ts = now || new Date().toISOString();
    const revBefore = next.revision;
    const before = {
      handoverStatus: next.handoverStatus,
      handedOverAt: next.handedOverAt,
      handoverBatchId: next.handoverBatchId
    };
    next.handoverStatus = HANDOVER_STATUS.WAITING;
    next.handedOverAt = null;
    next.handoverBatchId = null;
    next.handoverActor = null;
    next.handoverCodSnapshot = null;
    next.revision += 1;
    next.updatedAt = ts;

    const event = {
      eventId: eventId || createId('evt'),
      operationId: operationId || createId('op'),
      recordKey: next.recordKey,
      type: EVENT_TYPES.UNDO_HANDOVER,
      actor: validActor,
      timestamp: ts,
      reason: cleanReason,
      revisionBefore: revBefore,
      revisionAfter: next.revision,
      payload: {
        before,
        after: { handoverStatus: HANDOVER_STATUS.WAITING }
      }
    };

    return { record: next, event };
  }

  function observeCancelRequest({ record, cancelInfo, actor, operationId, eventId, now }) {
    const validActor = normalizeActor(actor);
    const next = cloneRecord(record);
    const currentStatus = getMisaStatus(next);
    if (currentStatus === MISA_STATUS.CANCELLED) {
      return { changed: false, record: next, event: null };
    }

    const ts = now || new Date().toISOString();
    const revBefore = next.revision;
    next.misaStatus = MISA_STATUS.CANCEL_PENDING_VERIFICATION;
    next.cancelObservation = {
      requestId: cancelInfo && cancelInfo.requestId ? String(cancelInfo.requestId) : '',
      cancelDate: cancelInfo && cancelInfo.cancelDate ? String(cancelInfo.cancelDate) : '',
      cancelReason: cancelInfo && cancelInfo.cancelReason ? String(cancelInfo.cancelReason) : '',
      paymentStatus: cancelInfo && cancelInfo.paymentStatus !== undefined ? cancelInfo.paymentStatus : null,
      functionInvoice: cancelInfo && cancelInfo.functionInvoice !== undefined ? cancelInfo.functionInvoice : null,
      observedAt: ts
    };
    next.revision += 1;
    next.updatedAt = ts;

    const event = {
      eventId: eventId || createId('evt'),
      operationId: operationId || createId('op'),
      recordKey: next.recordKey,
      type: EVENT_TYPES.CANCEL_REQUEST_OBSERVED,
      actor: validActor,
      timestamp: ts,
      note: next.cancelObservation.cancelReason || 'Ghi nhận yêu cầu hủy từ POS (chờ xác minh)',
      revisionBefore: revBefore,
      revisionAfter: next.revision,
      payload: next.cancelObservation
    };

    return { changed: true, record: next, event };
  }

  function confirmCancel({ record, source, reason, actor, operationId, eventId, now }) {
    const validActor = normalizeActor(actor);
    const validSource =
      source === 'misa_auto_response' || source === 'misa_read_refresh'
        ? source
        : 'manual_staff_confirm';
    const cleanReason = validSource === 'manual_staff_confirm'
      ? assertValidReason(reason, 'Lý do hủy')
      : String(reason || '').trim();

    const next = cloneRecord(record);
    if (getMisaStatus(next) === MISA_STATUS.CANCELLED) {
      return { changed: false, record: next, event: null };
    }

    const ts = now || new Date().toISOString();
    const revBefore = next.revision;
    next.misaStatus = MISA_STATUS.CANCELLED;
    next.cancelConfirmedAt = ts;
    next.cancelConfirmedSource = validSource;
    next.cancelReason = cleanReason || (next.cancelObservation && next.cancelObservation.cancelReason) || '';
    // Keep all existing line quantities & history untouched!
    next.revision += 1;
    next.updatedAt = ts;

    const event = {
      eventId: eventId || createId('evt'),
      operationId: operationId || createId('op'),
      recordKey: next.recordKey,
      type: EVENT_TYPES.CANCEL_CONFIRMED,
      actor: validActor,
      timestamp: ts,
      reason: next.cancelReason,
      revisionBefore: revBefore,
      revisionAfter: next.revision,
      payload: {
        source: validSource,
        cancelReason: next.cancelReason
      }
    };

    return { changed: true, record: next, event };
  }

  function confirmGoodsCustody({ record, custody, archive, reason, actor, operationId, eventId, now }) {
    const validActor = normalizeActor(actor);
    assertNotCancelledTerminal(record);
    if (custody !== GOODS_CUSTODY.NOT_DISPATCHED_AT_SHOP && custody !== GOODS_CUSTODY.DISPATCHED) {
      throw new Error('Trạng thái hàng thực tế không hợp lệ.');
    }
    const cleanReason = assertValidReason(reason, 'Lý do/ghi chú xác nhận tình trạng hàng');

    const next = cloneRecord(record);

    if (custody === GOODS_CUSTODY.NOT_DISPATCHED_AT_SHOP) {
      for (const l of next.lines) {
        if (l.acceptedQty > 0 || l.receivedQty > 0 || l.restockedQty > 0) {
          throw new Error(
            `Không thể xác nhận "Hàng chưa giao, đang ở shop" vì dòng ${l.skuCode || l.lineId} đã có ghi nhận khách nhận/đã về/nhập kho.`
          );
        }
      }
    }

    const ts = now || new Date().toISOString();
    const revBefore = next.revision;
    next.goodsCustody = custody;
    if (custody === GOODS_CUSTODY.NOT_DISPATCHED_AT_SHOP && archive !== false) {
      next.archived = true;
      next.archivedAt = ts;
      next.archiveReason = cleanReason;
    } else if (custody === GOODS_CUSTODY.DISPATCHED) {
      next.archived = false;
      // If dispatched and no returnExpectedQty was set yet on unresolved lines, mark remaining as returnExpectedQty
      for (const l of next.lines) {
        const d = computeLineDerived(l);
        if (d.unresolvedQty > 0) {
          l.returnExpectedQty += d.unresolvedQty;
          assertLineInvariants(l);
        }
      }
    }

    next.revision += 1;
    next.updatedAt = ts;

    const event = {
      eventId: eventId || createId('evt'),
      operationId: operationId || createId('op'),
      recordKey: next.recordKey,
      type: EVENT_TYPES.GOODS_CUSTODY_CONFIRMED,
      actor: validActor,
      timestamp: ts,
      reason: cleanReason,
      revisionBefore: revBefore,
      revisionAfter: next.revision,
      payload: {
        custody,
        archived: Boolean(next.archived)
      }
    };

    return { record: next, event };
  }

  function reportLineOutcomes({ record, updates, actor, operationId, eventId, now, note, reason }) {
    const validActor = normalizeActor(actor);
    assertNotCancelledTerminal(record);
    if (!Array.isArray(updates) || updates.length === 0) {
      throw new Error('Cần ít nhất một dòng để cập nhật kết quả.');
    }

    const next = cloneRecord(record);
    const changes = [];

    for (const upd of updates) {
      const line = next.lines.find(l => l.lineId === upd.lineId);
      if (!line) {
        throw new Error(`Không tìm thấy dòng hàng ${upd.lineId}.`);
      }

      const acceptedQty = Number(upd.acceptedQty);
      const returnExpectedQty = Number(upd.returnExpectedQty);
      assertNonNegativeInteger(acceptedQty, `Khách nhận (${line.skuCode})`);
      assertNonNegativeInteger(returnExpectedQty, `Cần trả (${line.skuCode})`);

      const before = {
        acceptedQty: line.acceptedQty,
        returnExpectedQty: line.returnExpectedQty
      };

      line.acceptedQty = acceptedQty;
      line.returnExpectedQty = returnExpectedQty;
      assertLineInvariants(line);

      if (before.acceptedQty !== line.acceptedQty || before.returnExpectedQty !== line.returnExpectedQty) {
        changes.push({
          lineId: line.lineId,
          skuCode: line.skuCode,
          before,
          after: {
            acceptedQty: line.acceptedQty,
            returnExpectedQty: line.returnExpectedQty
          }
        });
      }
    }

    if (changes.length === 0) {
      throw new Error('Không có thay đổi số lượng nào để lưu.');
    }

    // If allowPartialDelivery was false and returnExpected > 0, require exception reason (min 1 char)
    const totalReturnExp = next.lines.reduce((sum, l) => sum + l.returnExpectedQty, 0);
    let exceptionReason = '';
    if (next.shippingConfig && next.shippingConfig.allowPartialDelivery === false && totalReturnExp > 0) {
      exceptionReason = assertValidReason(reason || note, 'Lý do ngoại lệ giao 1 phần');
    }

    const ts = now || new Date().toISOString();
    const revBefore = next.revision;
    next.revision += 1;
    next.updatedAt = ts;

    const event = {
      eventId: eventId || createId('evt'),
      operationId: operationId || createId('op'),
      recordKey: next.recordKey,
      type: EVENT_TYPES.REPORT_OUTCOME,
      actor: validActor,
      timestamp: ts,
      note: note ? String(note).trim() : '',
      reason: exceptionReason || undefined,
      revisionBefore: revBefore,
      revisionAfter: next.revision,
      payload: { changes, isPartialException: Boolean(exceptionReason) }
    };

    return { record: next, event };
  }

  function updateRecordRecipient({ record, recipient, isRecipientSameAsSender, reason, actor, operationId, eventId, now }) {
    const validActor = normalizeActor(actor);
    assertNotCancelledTerminal(record);
    const norm = normalizeOptionalRecipient(recipient);
    if (!norm.valid) {
      throw new Error(norm.errors.join('; '));
    }

    const next = cloneRecord(record);
    const beforeRecipient = next.shippingConfig ? next.shippingConfig.recipient || null : null;

    if (!next.shippingConfig) {
      next.shippingConfig = {
        schemaVersion: 2,
        sender: null,
        recipient: norm.recipient,
        isRecipientSameAsSender: Boolean(isRecipientSameAsSender && norm.recipient),
        goodsCod: null,
        shippingFee: null,
        totalCod: null,
        allowPartialDelivery: false
      };
    } else {
      next.shippingConfig.recipient = norm.recipient;
      next.shippingConfig.isRecipientSameAsSender = Boolean(isRecipientSameAsSender && norm.recipient);
    }

    const ts = now || new Date().toISOString();
    const revBefore = next.revision;
    next.revision += 1;
    next.updatedAt = ts;

    const event = {
      eventId: eventId || createId('evt'),
      operationId: operationId || createId('op'),
      recordKey: next.recordKey,
      type: EVENT_TYPES.UPDATE_RECIPIENT,
      actor: validActor,
      timestamp: ts,
      reason: reason ? String(reason).trim() : 'Bổ sung/sửa thông tin người nhận',
      revisionBefore: revBefore,
      revisionAfter: next.revision,
      payload: {
        before: beforeRecipient,
        after: norm.recipient
      }
    };

    return { record: next, event };
  }

  function updateRecordShippingInfo({ record, shippingConfig, reason, actor, operationId, eventId, now }) {
    const validActor = normalizeActor(actor);
    assertNotCancelledTerminal(record);

    const existingSc = record.shippingConfig ? JSON.parse(JSON.stringify(record.shippingConfig)) : null;
    const incoming = shippingConfig && typeof shippingConfig === 'object' ? { ...shippingConfig } : {};
    if (!incoming.sender && existingSc && existingSc.sender) {
      incoming.sender = existingSc.sender;
    }

    const val = validateRecordShippingConfig(incoming);
    if (!val.valid) {
      const msg = val.missingFields.length > 0
        ? `Thiếu thông tin: ${val.missingFields.join(', ')}`
        : val.errors.join('; ');
      throw new Error(msg);
    }

    const next = cloneRecord(record);
    next.shippingConfig = val.normalizedConfig;

    const ts = now || new Date().toISOString();
    const revBefore = next.revision;
    next.revision += 1;
    next.updatedAt = ts;

    const cleanReason = reason !== undefined && reason !== null ? String(reason).trim() : '';
    const event = {
      eventId: eventId || createId('evt'),
      operationId: operationId || createId('op'),
      recordKey: next.recordKey,
      type: EVENT_TYPES.UPDATE_SHIPPING_INFO,
      actor: validActor,
      timestamp: ts,
      reason: cleanReason.length >= 1 ? cleanReason : 'Bổ sung/sửa thông tin giao SG',
      revisionBefore: revBefore,
      revisionAfter: next.revision,
      payload: {
        before: existingSc,
        after: next.shippingConfig
      }
    };

    return { record: next, event };
  }

  function markAllAccepted({ record, actor, operationId, eventId, now, note }) {
    const validActor = normalizeActor(actor);
    assertNotCancelledTerminal(record);
    const next = cloneRecord(record);

    for (const line of next.lines) {
      if (line.receivedQty > 0 || line.restockedQty > 0) {
        throw new Error(
          `Không thể đánh dấu "Khách nhận toàn bộ" vì dòng ${line.skuCode || line.lineId} đã có hàng nhận về (${line.receivedQty}) hoặc đã nhập kho (${line.restockedQty}).`
        );
      }
    }

    const changes = [];
    for (const line of next.lines) {
      const before = {
        acceptedQty: line.acceptedQty,
        returnExpectedQty: line.returnExpectedQty
      };
      line.acceptedQty = line.sentQty;
      line.returnExpectedQty = 0;
      assertLineInvariants(line);
      if (before.acceptedQty !== line.acceptedQty || before.returnExpectedQty !== line.returnExpectedQty) {
        changes.push({
          lineId: line.lineId,
          skuCode: line.skuCode,
          before,
          after: { acceptedQty: line.acceptedQty, returnExpectedQty: 0 }
        });
      }
    }

    if (changes.length === 0) {
      throw new Error('Tất cả các dòng đã ở trạng thái khách nhận toàn bộ.');
    }

    const ts = now || new Date().toISOString();
    const revBefore = next.revision;
    next.revision += 1;
    next.updatedAt = ts;

    const event = {
      eventId: eventId || createId('evt'),
      operationId: operationId || createId('op'),
      recordKey: next.recordKey,
      type: EVENT_TYPES.MARK_ALL_ACCEPTED,
      actor: validActor,
      timestamp: ts,
      note: note ? String(note).trim() : 'Khách nhận toàn bộ đơn',
      revisionBefore: revBefore,
      revisionAfter: next.revision,
      payload: { changes }
    };

    return { record: next, event };
  }

  function receiveReturnForRecord({ record, lineUpdates, actor, operationId, eventId, now, note }) {
    const validActor = normalizeActor(actor);
    assertNotCancelledTerminal(record);
    if (!Array.isArray(lineUpdates) || lineUpdates.length === 0) {
      throw new Error('Chưa nhập số lượng thực nhận.');
    }

    const next = cloneRecord(record);
    const changes = [];

    for (const upd of lineUpdates) {
      const delta = Number(upd.deltaReceivedQty);
      assertNonNegativeInteger(delta, `Số thực nhận (${upd.lineId})`);
      if (delta === 0) continue;

      const line = next.lines.find(l => l.lineId === upd.lineId);
      if (!line) {
        throw new Error(`Không tìm thấy dòng hàng ${upd.lineId}.`);
      }

      const before = line.receivedQty;
      line.receivedQty += delta;
      assertLineInvariants(line);

      changes.push({
        lineId: line.lineId,
        skuCode: line.skuCode,
        delta,
        before: { receivedQty: before },
        after: { receivedQty: line.receivedQty }
      });
    }

    if (changes.length === 0) {
      throw new Error('Tổng số lượng thực nhận phải lớn hơn 0.');
    }

    const ts = now || new Date().toISOString();
    const revBefore = next.revision;
    next.revision += 1;
    next.updatedAt = ts;

    const event = {
      eventId: eventId || createId('evt'),
      operationId: operationId || createId('op'),
      recordKey: next.recordKey,
      type: EVENT_TYPES.RECEIVE_RETURN,
      actor: validActor,
      timestamp: ts,
      note: note ? String(note).trim() : '',
      revisionBefore: revBefore,
      revisionAfter: next.revision,
      payload: { changes }
    };

    return { record: next, event };
  }

  function confirmRestock({ record, lineUpdates, actor, operationId, eventId, now, voucherNo, note }) {
    const validActor = normalizeActor(actor);
    assertNotCancelledTerminal(record);
    if (!Array.isArray(lineUpdates) || lineUpdates.length === 0) {
      throw new Error('Chưa nhập số lượng nhập kho.');
    }

    const next = cloneRecord(record);
    const changes = [];

    for (const upd of lineUpdates) {
      const delta = Number(upd.deltaRestockedQty);
      assertNonNegativeInteger(delta, `Số nhập kho (${upd.lineId})`);
      if (delta === 0) continue;

      const line = next.lines.find(l => l.lineId === upd.lineId);
      if (!line) {
        throw new Error(`Không tìm thấy dòng hàng ${upd.lineId}.`);
      }

      const before = line.restockedQty;
      line.restockedQty += delta;
      assertLineInvariants(line);

      changes.push({
        lineId: line.lineId,
        skuCode: line.skuCode,
        delta,
        before: { restockedQty: before },
        after: { restockedQty: line.restockedQty }
      });
    }

    if (changes.length === 0) {
      throw new Error('Tổng số lượng nhập kho phải lớn hơn 0.');
    }

    const ts = now || new Date().toISOString();
    const revBefore = next.revision;
    next.revision += 1;
    next.updatedAt = ts;

    const event = {
      eventId: eventId || createId('evt'),
      operationId: operationId || createId('op'),
      recordKey: next.recordKey,
      type: EVENT_TYPES.CONFIRM_RESTOCK,
      actor: validActor,
      timestamp: ts,
      voucherNo: voucherNo ? String(voucherNo).trim() : '',
      note: note ? String(note).trim() : '',
      revisionBefore: revBefore,
      revisionAfter: next.revision,
      payload: { changes }
    };

    return { record: next, event };
  }

  function adjustLineQuantities({ record, lineId, nextQuantities, reason, actor, operationId, eventId, now }) {
    const validActor = normalizeActor(actor);
    assertNotCancelledTerminal(record);
    const cleanReason = assertValidReason(reason, 'Lý do sửa sai');

    const next = cloneRecord(record);
    const line = next.lines.find(l => l.lineId === lineId);
    if (!line) {
      throw new Error(`Không tìm thấy dòng hàng ${lineId}.`);
    }

    const before = {
      acceptedQty: line.acceptedQty,
      returnExpectedQty: line.returnExpectedQty,
      receivedQty: line.receivedQty,
      restockedQty: line.restockedQty
    };

    if (nextQuantities.acceptedQty !== undefined) line.acceptedQty = Number(nextQuantities.acceptedQty);
    if (nextQuantities.returnExpectedQty !== undefined) line.returnExpectedQty = Number(nextQuantities.returnExpectedQty);
    if (nextQuantities.receivedQty !== undefined) line.receivedQty = Number(nextQuantities.receivedQty);
    if (nextQuantities.restockedQty !== undefined) line.restockedQty = Number(nextQuantities.restockedQty);

    assertLineInvariants(line);

    const after = {
      acceptedQty: line.acceptedQty,
      returnExpectedQty: line.returnExpectedQty,
      receivedQty: line.receivedQty,
      restockedQty: line.restockedQty
    };

    if (
      before.acceptedQty === after.acceptedQty &&
      before.returnExpectedQty === after.returnExpectedQty &&
      before.receivedQty === after.receivedQty &&
      before.restockedQty === after.restockedQty
    ) {
      throw new Error('Giá trị điều chỉnh giống hệt giá trị hiện tại.');
    }

    const ts = now || new Date().toISOString();
    const revBefore = next.revision;
    next.revision += 1;
    next.updatedAt = ts;

    const event = {
      eventId: eventId || createId('evt'),
      operationId: operationId || createId('op'),
      recordKey: next.recordKey,
      type: EVENT_TYPES.ADJUST_QUANTITIES,
      actor: validActor,
      timestamp: ts,
      reason: cleanReason,
      revisionBefore: revBefore,
      revisionAfter: next.revision,
      payload: {
        lineId: line.lineId,
        skuCode: line.skuCode,
        before,
        after
      }
    };

    return { record: next, event };
  }

  /**
   * Reconcile record against MISA read result.
   * Accepts either raw MISA data (legacy) or structured { status: 'ok'|'not_found'|'error', data, message }.
   * Never auto-cancels from errors or not_found alone.
   */
  function reconcileWithMisaSnapshot({ record, readResult, latestMisaData, actor, operationId, eventId, now }) {
    const validActor = normalizeActor(actor);
    const next = cloneRecord(record);
    const ts = now || new Date().toISOString();

    let structured = readResult;
    if (!structured) {
      structured = latestMisaData ? { status: 'ok', data: latestMisaData } : { status: 'not_found' };
    }

    if (structured.status === 'error') {
      // Do NOT mark mismatch or cancelled on network/auth/HTTP errors!
      return {
        changed: false,
        readError: true,
        message: structured.message || 'Không thể đọc trạng thái MISA (lỗi mạng/phiên).',
        mismatches: [],
        record: next,
        event: null
      };
    }

    const mismatches = [];
    if (structured.status === 'not_found' || !structured.data) {
      mismatches.push('Không tìm thấy hóa đơn trên MISA (chưa đủ cơ sở tự khẳng định đã hủy; vui lòng kiểm tra và xác nhận thủ công nếu đã hủy).');
    } else {
      const latest = normalizeMisaInvoiceData(structured.data);
      if (latest.lines.length !== next.lines.length) {
        mismatches.push(`Số dòng hàng thay đổi: gốc ${next.lines.length}, MISA hiện tại ${latest.lines.length}.`);
      }
      for (const origLine of next.lines) {
        const match = latest.lines.find(l => l.lineId === origLine.lineId);
        if (!match) {
          mismatches.push(`Dòng ${origLine.skuCode || origLine.lineId} không còn trên hóa đơn MISA.`);
        } else {
          const expectedMisaQty =
            next.latestMisaSnapshot &&
            next.latestMisaSnapshot.lines &&
            Array.isArray(next.latestMisaSnapshot.lines)
              ? (() => {
                  const snapLine = next.latestMisaSnapshot.lines.find((sl) => sl.lineId === origLine.lineId);
                  return snapLine ? Number(snapLine.quantity) : 0;
                })()
              : (next.misaSnapshot &&
                 next.misaSnapshot.expectedQuantitiesByLine &&
                 next.misaSnapshot.expectedQuantitiesByLine[origLine.lineId] !== undefined
                  ? Number(next.misaSnapshot.expectedQuantitiesByLine[origLine.lineId])
                  : origLine.sentQty);
          if (match.sentQty !== expectedMisaQty) {
            mismatches.push(`Dòng ${origLine.skuCode}: SL kỳ vọng trên MISA ${expectedMisaQty} ≠ MISA ${match.sentQty}.`);
          }
          if (match.skuCode !== origLine.skuCode) {
            mismatches.push(`Dòng ${origLine.lineId}: SKU gốc ${origLine.skuCode} ≠ MISA ${match.skuCode}.`);
          }
        }
      }
    }

    if (mismatches.length === 0) {
      if (next.needsReconciliation) {
        next.needsReconciliation = false;
        next.reconciliationReason = null;
      }
      return { changed: false, mismatches: [], record: next, event: null };
    }

    next.needsReconciliation = true;
    next.reconciliationReason = mismatches.join(' ');
    const revBefore = next.revision;
    next.revision += 1;
    next.updatedAt = ts;

    const event = {
      eventId: eventId || createId('evt'),
      operationId: operationId || createId('op'),
      recordKey: next.recordKey,
      type: EVENT_TYPES.RECONCILE_MISMATCH,
      actor: validActor,
      timestamp: ts,
      revisionBefore: revBefore,
      revisionAfter: next.revision,
      payload: { mismatches, readStatus: structured.status }
    };

    return { changed: true, mismatches, record: next, event };
  }

  function snapshotSignature(snap) {
    if (!snap) return '';
    return JSON.stringify({
      refId: snap.refId,
      refNo: snap.refNo,
      editVersion: snap.editVersion || null,
      paymentStatus: snap.paymentStatus !== undefined ? snap.paymentStatus : null,
      isCancelled: Boolean(snap.isCancelled),
      totalAmount: snap.totalAmount,
      lines: (snap.lines || []).map((l) => ({
        lineId: l.lineId,
        skuCode: l.skuCode,
        itemName: l.itemName || '',
        quantity: l.quantity,
        unitPrice: l.unitPrice,
        totalAmount: l.totalAmount
      }))
    });
  }

  /**
   * Read-only refresh from MISA (user edited invoice directly on MISA UI).
   * - Never mutates MISA, never alters shippingConfig/COD, never auto-marks accepted/received/restocked.
   * - If unhanded and no local outcomes yet: updates planned lines cleanly.
   * - If handed over or already has outcomes: preserves sentQty/batch/outcomes/history,
   *   updates latestMisaSnapshot & line.misaQty / line.removedFromMisa, and marks added lines as notHandedOver.
   * - Cancelled records can refresh read-only latestMisaSnapshot but remain cancelled & business read-only.
   */
  function applyMisaRefreshSnapshot({ record, misaDetail, actor, operationId, eventId, now }) {
    const validActor = normalizeActor(actor);
    if (!record) throw new Error('Không tìm thấy hồ sơ theo dõi local.');
    const latest = normalizeMisaInvoiceData(misaDetail);

    if (record.refId && latest.refId !== record.refId) {
      throw new Error(`RefID trên MISA (${latest.refId}) không khớp hồ sơ (${record.refId}).`);
    }
    if (record.refNo && latest.refNo !== record.refNo) {
      throw new Error(`Số hóa đơn trên MISA (${latest.refNo}) không khớp hồ sơ (${record.refNo}).`);
    }
    if (latest.branchId && record.branchId && latest.branchId !== record.branchId) {
      throw new Error(`Chi nhánh trên MISA (${latest.branchId}) không khớp hồ sơ (${record.branchId}).`);
    }

    const ts = now || new Date().toISOString();
    const isHandedOver = getHandoverStatus(record) === HANDOVER_STATUS.HANDED_OVER;
    const hasAnyOutcome = (record.lines || []).some(
      (l) => l.acceptedQty > 0 || l.returnExpectedQty > 0 || l.receivedQty > 0 || l.restockedQty > 0
    );
    const isCancelled = getMisaStatus(record) === MISA_STATUS.CANCELLED;
    const preserveHandoverLines = isCancelled || isHandedOver || hasAnyOutcome;

    const existingLineIds = new Set((record.lines || []).map((l) => l.lineId));
    const nextSnapshot = {
      refId: latest.refId,
      refNo: latest.refNo,
      editVersion: latest.editVersion !== undefined ? latest.editVersion : null,
      paymentStatus: latest.paymentStatus !== undefined ? latest.paymentStatus : null,
      isCancelled: Boolean(latest.isMisaCancelled),
      totalAmount: latest.totalAmount,
      syncedAt: ts,
      lines: latest.lines.map((l) => ({
        lineId: l.lineId,
        refDetailId: l.refDetailId || null,
        skuCode: l.skuCode,
        itemName: l.itemName,
        unitName: l.unitName,
        unitPrice: l.unitPrice,
        quantity: l.sentQty,
        totalAmount: l.totalAmount,
        isAddedAfterHandover: preserveHandoverLines && !existingLineIds.has(l.lineId)
      }))
    };

    // Priority 1: MISA read confirms PaymentStatus === 4 (cancelled) on an active/non-cancelled record.
    // Runs BEFORE any line-diff / sentQty / handover / completed / needsReconciliation checks!
    if (latest.isMisaCancelled && !isCancelled) {
      const next = cloneRecord(record);
      next.refId = latest.refId || next.refId;
      next.totalAmount = latest.totalAmount;
      next.latestMisaSnapshot = nextSnapshot;
      next.misaStatus = MISA_STATUS.CANCELLED;
      next.cancelConfirmedAt = latest.cancelDate || ts;
      next.cancelConfirmedSource = 'misa_read_refresh';
      next.cancelReason =
        latest.cancelReason ||
        (next.cancelObservation && next.cancelObservation.cancelReason) ||
        'Hủy trực tiếp trên MISA (đọc qua Cập nhật từ MISA)';
      next.needsReconciliation = false;
      next.reconciliationReason = null;

      const revBefore = next.revision;
      next.revision += 1;
      next.updatedAt = ts;

      const event = {
        eventId: eventId || createId('evt'),
        operationId: operationId || createId('op_misa_refresh_cancel'),
        recordKey: next.recordKey,
        type: EVENT_TYPES.CANCEL_CONFIRMED,
        actor: validActor,
        timestamp: ts,
        reason: next.cancelReason,
        revisionBefore: revBefore,
        revisionAfter: next.revision,
        payload: {
          source: 'misa_read_refresh',
          paymentStatus: latest.paymentStatus,
          misaSnapshot: nextSnapshot
        }
      };

      return { changed: true, record: next, event };
    }

    if (record.latestMisaSnapshot && snapshotSignature(record.latestMisaSnapshot) === snapshotSignature(nextSnapshot)) {
      return { changed: false, record: cloneRecord(record), event: null };
    }

    const next = cloneRecord(record);
    const beforeSummary = {
      totalAmount: next.totalAmount,
      lines: (next.lines || []).map((l) => ({ lineId: l.lineId, skuCode: l.skuCode, sentQty: l.sentQty, misaQty: l.misaQty }))
    };

    if (!preserveHandoverLines) {
      // Unhanded order without outcomes: update planned lines to match latest MISA invoice
      next.lines = latest.lines.map((l) => ({
        ...l,
        misaQty: l.sentQty,
        removedFromMisa: false
      }));
    } else {
      // Handed over, has outcomes, or cancelled: preserve sentQty/batch/history untouched!
      const latestById = new Map(latest.lines.map((l) => [l.lineId, l]));
      next.lines = (next.lines || []).map((orig) => {
        const matched = latestById.get(orig.lineId);
        if (matched) {
          return {
            ...orig,
            misaQty: matched.sentQty,
            misaUnitPrice: matched.unitPrice,
            misaTotalAmount: matched.totalAmount,
            removedFromMisa: false
          };
        }
        return {
          ...orig,
          misaQty: 0,
          removedFromMisa: true
        };
      });
    }

    next.refId = latest.refId || next.refId;
    next.totalAmount = latest.totalAmount;
    next.latestMisaSnapshot = nextSnapshot;
    next.needsReconciliation = false;
    next.reconciliationReason = null;

    const revBefore = next.revision;
    next.revision += 1;
    next.updatedAt = ts;

    const event = {
      eventId: eventId || createId('evt'),
      operationId: operationId || createId('op_misa_refresh'),
      recordKey: next.recordKey,
      type: EVENT_TYPES.MISA_REFRESH_SYNCED,
      actor: validActor,
      timestamp: ts,
      reason: 'Cập nhật dữ liệu đọc từ MISA',
      revisionBefore: revBefore,
      revisionAfter: next.revision,
      payload: {
        mode: preserveHandoverLines ? 'preserve_handover_snapshot' : 'unhanded_plan_updated',
        before: beforeSummary,
        after: {
          totalAmount: nextSnapshot.totalAmount,
          editVersion: nextSnapshot.editVersion,
          lines: nextSnapshot.lines
        }
      }
    };

    return { changed: true, record: next, event };
  }

  /**
   * Compute line-by-line diff between original handover lines and latest MISA snapshot lines.
   * Matches strictly by lineId (RefDetailID) — never by array index or stripped SKU.
   */
  function computeMisaSnapshotDiff(handoverLines, snapshotLines) {
    const origList = Array.isArray(handoverLines) ? handoverLines : [];
    const snapList = Array.isArray(snapshotLines) ? snapshotLines : [];
    const origById = new Map(origList.map((l) => [l.lineId, l]));
    const snapById = new Map(snapList.map((l) => [l.lineId, l]));

    const addedLines = [];
    const removedLines = [];
    const qtyChangedLines = [];
    const unchangedLines = [];

    for (const sl of snapList) {
      const orig = origById.get(sl.lineId);
      if (!orig) {
        addedLines.push(sl);
      } else {
        const snapQty = Number(sl.quantity !== undefined ? sl.quantity : sl.sentQty) || 0;
        const origQty = Number(orig.sentQty) || 0;
        if (snapQty !== origQty) {
          qtyChangedLines.push({ orig, snap: sl, origQty, snapQty });
        } else {
          unchangedLines.push({ orig, snap: sl });
        }
      }
    }

    for (const orig of origList) {
      if (!snapById.has(orig.lineId)) {
        removedLines.push(orig);
      }
    }

    const hasDiff = addedLines.length > 0 || removedLines.length > 0 || qtyChangedLines.length > 0;
    return { hasDiff, addedLines, removedLines, qtyChangedLines, unchangedLines };
  }

  /**
   * Record optional local classification that the shop handled post-handover product exchange directly.
   * Never mutates sentQty/acceptedQty/returnExpectedQty/receivedQty/restockedQty, handoverStatus, or COD.
   */
  function markShopHandledExchange({ record, note, actor, operationId, eventId, now }) {
    const validActor = normalizeActor(actor);
    assertNotCancelledTerminal(record);

    const next = cloneRecord(record);
    const ts = now || new Date().toISOString();
    const revBefore = next.revision;
    const cleanNote = note !== undefined && note !== null ? String(note).trim() : '';

    next.shopExchangeResolution = {
      resolvedByShop: true,
      note: cleanNote || 'Shop tự xử lý đổi hàng sau giao',
      actor: validActor,
      timestamp: ts,
      snapshotSyncedAt: next.latestMisaSnapshot && next.latestMisaSnapshot.syncedAt ? next.latestMisaSnapshot.syncedAt : null
    };
    next.needsReconciliation = false;
    next.reconciliationReason = null;
    next.revision += 1;
    next.updatedAt = ts;

    const event = {
      eventId: eventId || createId('evt'),
      operationId: operationId || createId('op_shop_exchange'),
      recordKey: next.recordKey,
      type: EVENT_TYPES.SHOP_EXCHANGE_RECORDED,
      actor: validActor,
      timestamp: ts,
      note: next.shopExchangeResolution.note,
      revisionBefore: revBefore,
      revisionAfter: next.revision,
      payload: {
        snapshotSyncedAt: next.shopExchangeResolution.snapshotSyncedAt
      }
    };

    return { record: next, event };
  }

  function applyMisaAmendmentVerified({ record, misaSnapshot, updates, reason, actor, operationId, eventId, now }) {
    const validActor = normalizeActor(actor);
    assertNotCancelledTerminal(record);

    // Apply local outcome (preserving sentQty, receivedQty, restockedQty, shippingConfig/COD)
    const outcomeRes = reportLineOutcomes({
      record,
      updates,
      reason: reason || 'Cập nhật hóa đơn MISA theo kết quả giao 1 phần',
      actor: validActor,
      operationId,
      eventId,
      now
    });

    const next = outcomeRes.record;
    const ts = now || new Date().toISOString();
    const expectedQuantitiesByLine = {};
    for (const l of next.lines) {
      expectedQuantitiesByLine[l.lineId] = l.acceptedQty;
    }

    next.misaSnapshot = {
      refId: (misaSnapshot && misaSnapshot.refId) || next.refId,
      refNo: (misaSnapshot && misaSnapshot.refNo) || next.refNo,
      editVersion: (misaSnapshot && misaSnapshot.editVersion) || null,
      totalAmount: misaSnapshot && misaSnapshot.totalAmount !== undefined ? Number(misaSnapshot.totalAmount) : null,
      expectedQuantitiesByLine,
      expectedAmendment: true,
      amendedAt: ts,
      amendmentOpId: operationId || null
    };
    next.needsReconciliation = false;

    const event = {
      eventId: eventId || createId('evt'),
      operationId: operationId || createId('op_misa_amend'),
      recordKey: next.recordKey,
      type: EVENT_TYPES.MISA_AMENDMENT_VERIFIED,
      actor: validActor,
      timestamp: ts,
      reason: reason || 'Cập nhật hóa đơn MISA theo kết quả giao 1 phần',
      revisionBefore: record.revision,
      revisionAfter: next.revision,
      payload: {
        amendmentOpId: operationId || null,
        misaSnapshot: next.misaSnapshot,
        updates: outcomeRes.event ? outcomeRes.event.payload.changes : []
      }
    };

    return { record: next, event };
  }

  function validateBackupPayload(payload, expectedTenant, existingRecordsMap) {
    if (!payload || typeof payload !== 'object') {
      throw new Error('File backup không phải JSON object hợp lệ.');
    }
    if (!SUPPORTED_BACKUP_VERSIONS.includes(payload.schemaVersion)) {
      throw new Error(`Phiên bản schema không tương thích: ${payload.schemaVersion} (hỗ trợ ${SUPPORTED_BACKUP_VERSIONS.join(', ')}).`);
    }
    if (!Array.isArray(payload.records) || !Array.isArray(payload.events)) {
      throw new Error('File backup thiếu danh sách records hoặc events.');
    }

    const validTenant = expectedTenant ? assertValidTenant(expectedTenant) : null;
    const conflicts = [];

    for (const r of payload.records) {
      if (!r || !r.recordKey || !r.companyCode || !r.branchId || !r.refId) {
        throw new Error('Backup chứa hồ sơ thiếu khóa định danh.');
      }
      if (validTenant && (r.companyCode !== validTenant.companyCode || r.branchId !== validTenant.branchId)) {
        throw new Error(
          `Backup thuộc chi nhánh/công ty khác (${r.companyCode}/${r.branchId}), không khớp phiên hiện tại (${validTenant.companyCode}/${validTenant.branchId}).`
        );
      }
      if (!Array.isArray(r.lines) || r.lines.length === 0) {
        throw new Error(`Hồ sơ ${r.refNo || r.recordKey} không có dòng hàng.`);
      }
      r.lines.forEach(assertLineInvariants);

      if (existingRecordsMap && existingRecordsMap[r.recordKey]) {
        const current = existingRecordsMap[r.recordKey];
        if (current.revision > r.revision) {
          conflicts.push({
            recordKey: r.recordKey,
            refNo: r.refNo,
            currentRevision: current.revision,
            backupRevision: r.revision,
            reason: 'Dữ liệu hiện tại mới hơn bản backup'
          });
        }
      }
    }

    return { valid: true, conflicts };
  }

  function generatePendingCsv(records) {
    const headers = [
      'Số HĐ',
      'Trạng thái MISA',
      'Trạng thái bàn giao',
      'Đợt bàn giao',
      'CTV (người gửi)',
      'Khách hàng (người nhận)',
      'SĐT người nhận',
      'Địa chỉ người nhận',
      'COD',
      'SL dự kiến hoàn',
      'Món dự kiến hoàn',
      'Ngày tạo',
      'SKU',
      'Tên sản phẩm',
      'Gửi',
      'Khách nhận',
      'Chờ kết quả',
      'Cần trả',
      'Đã về',
      'Còn thiếu',
      'Đã nhập kho',
      'Chờ nhập kho'
    ];
    const rows = [headers.map(escapeCsvCell).join(',')];

    for (const r of records || []) {
      const s = computeRecordSummary(r);
      if (s.isCompleted || s.isCancelled) continue;
      const sc = r.shippingConfig || null;
      const senderName = sc && sc.sender && sc.sender.name ? sc.sender.name : (r.customerName || '');
      const rec = sc && sc.recipient ? sc.recipient : null;
      const recName = rec && rec.name ? rec.name : 'Chưa bổ sung';
      const recTel = rec && rec.tel ? String(rec.tel) : '';
      const recAddr = rec && (rec.fullAddress || rec.address) ? (rec.fullAddress || rec.address) : '';
      const codVal = sc && sc.totalCod !== null && sc.totalCod !== undefined ? sc.totalCod : '';
      const expQty = sc && sc.expectedReturnQty !== null && sc.expectedReturnQty !== undefined ? sc.expectedReturnQty : '';
      const expText = sc && sc.expectedReturnItemText ? sc.expectedReturnItemText : '';

      for (const l of r.lines || []) {
        const d = computeLineDerived(l);
        rows.push([
          r.refNo,
          s.misaStatus,
          s.handoverStatus,
          r.handoverBatchId || '',
          senderName,
          recName,
          recTel ? `'${recTel}` : '',
          recAddr,
          codVal,
          expQty,
          expText,
          r.refDate || r.createdAt,
          l.skuCode || '',
          l.itemName || '',
          l.sentQty,
          l.acceptedQty,
          d.unresolvedQty,
          l.returnExpectedQty,
          l.receivedQty,
          d.outstandingReturnQty,
          l.restockedQty,
          d.pendingRestockQty
        ].map(escapeCsvCell).join(','));
      }
    }

    return '\uFEFF' + rows.join('\r\n');
  }

  function toVnDateKey(isoStr) {
    if (!isoStr) return '';
    const d = new Date(isoStr);
    if (Number.isNaN(d.getTime())) return '';
    try {
      const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Ho_Chi_Minh',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
      }).formatToParts(d);
      const get = (t) => (parts.find((p) => p.type === t) || {}).value || '';
      if (get('year') && get('month') && get('day')) {
        return `${get('year')}-${get('month')}-${get('day')}`;
      }
    } catch (e) {}
    const vn = new Date(d.getTime() + 7 * 3600 * 1000);
    const pad = (n) => String(n).padStart(2, '0');
    return `${vn.getUTCFullYear()}-${pad(vn.getUTCMonth() + 1)}-${pad(vn.getUTCDate())}`;
  }

  function formatVnDateLabel(dateKey) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateKey || ''));
    return m ? `${m[3]}/${m[2]}/${m[1]}` : String(dateKey || '');
  }

  /**
   * Aggregate handed-over (non-cancelled) records by actual handover date (Asia/Ho_Chi_Minh).
   * - Dedups by recordKey.
   * - Uses handoverCodSnapshot (or batch snapshot) first, falls back to shippingConfig.totalCod,
   *   and counts missingCodCount without inventing 0 or using MISA TotalAmount.
   */
  function computeDeliverySummary({ records, batches, dateFrom, dateTo }) {
    const batchMap = new Map();
    for (const b of batches || []) {
      if (b && b.batchId) batchMap.set(b.batchId, b);
    }

    const seenKeys = new Set();
    const byDate = new Map();
    let missingHandoverDateCount = 0;

    for (const r of records || []) {
      if (!r || !r.recordKey || seenKeys.has(r.recordKey)) continue;
      seenKeys.add(r.recordKey);

      if (getMisaStatus(r) === MISA_STATUS.CANCELLED) continue;
      if (getHandoverStatus(r) !== HANDOVER_STATUS.HANDED_OVER) continue;

      const batch = r.handoverBatchId ? batchMap.get(r.handoverBatchId) : null;
      const handedOverIso = r.handedOverAt || (batch && batch.handedOverAt) || '';
      const dateKey = toVnDateKey(handedOverIso);
      if (!dateKey) {
        missingHandoverDateCount += 1;
        continue;
      }

      if (dateFrom && dateKey < dateFrom) continue;
      if (dateTo && dateKey > dateTo) continue;

      let row = byDate.get(dateKey);
      if (!row) {
        row = {
          dateKey,
          dateLabel: formatVnDateLabel(dateKey),
          orderCount: 0,
          knownCodSum: 0,
          missingCodCount: 0,
          fallbackCodCount: 0
        };
        byDate.set(dateKey, row);
      }

      row.orderCount += 1;

      const snapCod = r.handoverCodSnapshot;
      const sc = r.shippingConfig || null;
      if (snapCod !== undefined && snapCod !== null && Number.isFinite(Number(snapCod))) {
        row.knownCodSum += Number(snapCod);
      } else if (sc && sc.totalCod !== null && sc.totalCod !== undefined && Number.isFinite(Number(sc.totalCod))) {
        row.knownCodSum += Number(sc.totalCod);
        row.fallbackCodCount += 1;
      } else {
        row.missingCodCount += 1;
      }
    }

    const rows = Array.from(byDate.values()).sort((a, b) => b.dateKey.localeCompare(a.dateKey));
    let totalOrders = 0;
    let totalKnownCod = 0;
    let totalMissingCod = 0;
    let totalFallbackCod = 0;
    for (const row of rows) {
      totalOrders += row.orderCount;
      totalKnownCod += row.knownCodSum;
      totalMissingCod += row.missingCodCount;
      totalFallbackCod += row.fallbackCodCount;
    }

    return {
      rows,
      totalOrders,
      totalKnownCod,
      totalMissingCod,
      totalFallbackCod,
      missingHandoverDateCount
    };
  }

  function evaluateSingleDeliveryShift(batch, recordMap) {
    if (!batch || !batch.batchId) return null;
    const explicitStatus = batch.status || null;
    if (explicitStatus === SHIFT_STATUS.VOIDED) {
      return {
        batchId: batch.batchId,
        handedOverAt: batch.handedOverAt || '',
        actor: batch.actor || null,
        status: SHIFT_STATUS.VOIDED,
        isLegacyInferred: false,
        recordCount: 0,
        resolvedCount: 0,
        unresolvedCount: 0,
        cancelledCount: 0,
        totalCodKnown: batch.totalCodKnown || 0,
        missingCodCount: batch.missingCodCount || 0,
        records: [],
        unresolvedRecords: [],
        canClose: false,
        canVoidEmpty: false
      };
    }

    const keysSet = new Set(Array.isArray(batch.recordKeys) ? batch.recordKeys : []);
    for (const r of recordMap.values()) {
      if (r && r.handoverBatchId === batch.batchId && r.recordKey) {
        keysSet.add(r.recordKey);
      }
    }

    const effectiveRecords = [];
    const unresolvedRecords = [];
    let resolvedCount = 0;
    let cancelledCount = 0;
    let missingRecordCount = 0;

    for (const rk of keysSet) {
      const r = recordMap.get(rk);
      if (!r) {
        missingRecordCount += 1;
        continue;
      }
      if (getMisaStatus(r) === MISA_STATUS.CANCELLED) {
        cancelledCount += 1;
        continue;
      }
      if (getHandoverStatus(r) !== HANDOVER_STATUS.HANDED_OVER) {
        // Undone handover or not currently handed over
        continue;
      }
      if (r.handoverBatchId && r.handoverBatchId !== batch.batchId) {
        // Re-handed over to a different batch
        continue;
      }

      effectiveRecords.push(r);
      let isUnresolved = false;
      try {
        const s = computeRecordSummary(r);
        isUnresolved = !s || s.hasUnresolved;
      } catch (e) {
        isUnresolved = true;
      }
      if (isUnresolved) {
        unresolvedRecords.push(r);
      } else {
        resolvedCount += 1;
      }
    }

    const canVoidEmpty = effectiveRecords.length === 0 && missingRecordCount === 0;
    let derivedStatus = explicitStatus;
    let isLegacyInferred = false;
    if (!derivedStatus) {
      isLegacyInferred = true;
      if (unresolvedRecords.length > 0 || missingRecordCount > 0) {
        derivedStatus = SHIFT_STATUS.OPEN;
      } else {
        derivedStatus = SHIFT_STATUS.COMPLETED;
      }
    }

    return {
      batchId: batch.batchId,
      handedOverAt: batch.handedOverAt || '',
      actor: batch.actor || null,
      status: derivedStatus,
      completedAt: batch.completedAt || null,
      completedBy: batch.completedBy || null,
      completedSource: isLegacyInferred && derivedStatus === SHIFT_STATUS.COMPLETED ? 'legacy_inferred' : (batch.completedSource || null),
      isLegacyInferred,
      recordCount: effectiveRecords.length,
      resolvedCount,
      unresolvedCount: unresolvedRecords.length + missingRecordCount,
      missingRecordCount,
      cancelledCount,
      totalCodKnown: batch.totalCodKnown || 0,
      missingCodCount: batch.missingCodCount || 0,
      records: effectiveRecords,
      unresolvedRecords,
      canClose: derivedStatus === SHIFT_STATUS.OPEN && unresolvedRecords.length === 0 && missingRecordCount === 0 && effectiveRecords.length > 0,
      canVoidEmpty: derivedStatus === SHIFT_STATUS.OPEN && canVoidEmpty
    };
  }

  function evaluateDeliveryShiftState({ records, batches, tenant }) {
    const validTenant = tenant && tenant.companyCode && tenant.branchId ? tenant : null;
    const recordMap = new Map();
    for (const r of records || []) {
      if (!r || !r.recordKey) continue;
      if (validTenant && (r.companyCode !== validTenant.companyCode || r.branchId !== validTenant.branchId)) continue;
      recordMap.set(r.recordKey, r);
    }

    const batchMap = new Map();
    for (const b of batches || []) {
      if (!b || !b.batchId) continue;
      if (validTenant && (b.companyCode !== validTenant.companyCode || b.branchId !== validTenant.branchId)) continue;
      batchMap.set(b.batchId, b);
    }

    const openShifts = [];
    const voidableEmptyShifts = [];
    const completedShifts = [];
    const seenBatchIds = new Set();

    for (const b of batchMap.values()) {
      const ev = evaluateSingleDeliveryShift(b, recordMap);
      if (!ev) continue;
      seenBatchIds.add(ev.batchId);
      if (ev.status === SHIFT_STATUS.OPEN) {
        if (ev.canVoidEmpty) {
          voidableEmptyShifts.push(ev);
        } else {
          openShifts.push(ev);
        }
      } else if (ev.status === SHIFT_STATUS.COMPLETED) {
        completedShifts.push(ev);
      }
    }

    openShifts.sort((a, b) => String(b.handedOverAt).localeCompare(String(a.handedOverAt)));

    // Orphan handed_over records that have unresolved outcomes and no valid batch
    const orphanUnresolvedRecords = [];
    for (const r of recordMap.values()) {
      if (getMisaStatus(r) === MISA_STATUS.CANCELLED) continue;
      if (getHandoverStatus(r) !== HANDOVER_STATUS.HANDED_OVER) continue;
      const hasValidBatch = r.handoverBatchId && batchMap.has(r.handoverBatchId);
      if (hasValidBatch) continue;
      let isUnresolved = false;
      try {
        const s = computeRecordSummary(r);
        isUnresolved = !s || s.hasUnresolved;
      } catch (e) {
        isUnresolved = true;
      }
      if (isUnresolved) {
        orphanUnresolvedRecords.push(r);
      }
    }

    const totalUnresolvedCount = openShifts.reduce((sum, s) => sum + s.unresolvedCount, 0) + orphanUnresolvedRecords.length;
    const hasBlockingShift = openShifts.length > 0 || orphanUnresolvedRecords.length > 0;

    let blockingReason = '';
    if (hasBlockingShift) {
      const primary = openShifts[0];
      const dateStr = primary && primary.handedOverAt ? formatVnDateLabel(toVnDateKey(primary.handedOverAt)) : '';
      const detailParts = [];
      if (primary) {
        detailParts.push(`Ca ${primary.batchId}${dateStr ? ` (${dateStr})` : ''}`);
      } else {
        detailParts.push('Ca cũ cần hoàn tất');
      }
      if (openShifts.length > 1) {
        detailParts.push(`tổng ${openShifts.length} ca chưa đóng`);
      }
      if (totalUnresolvedCount > 0) {
        detailParts.push(`${totalUnresolvedCount} đơn chưa báo kết quả`);
      } else {
        detailParts.push('đã đủ kết quả, chờ bấm Xác nhận hoàn thành ca');
      }
      blockingReason = `Ca giao trước chưa hoàn thành. Vui lòng xác nhận kết quả và hoàn thành ca trước khi bàn giao ca mới. (${detailParts.join(' · ')})`;
    }

    return {
      openShifts,
      voidableEmptyShifts,
      completedShifts,
      orphanUnresolvedRecords,
      hasBlockingShift,
      totalUnresolvedCount,
      blockingReason
    };
  }

  function completeDeliveryShift({ batch, records, actor, operationId, eventId, note, now }) {
    const validActor = normalizeActor(actor);
    if (!batch || !batch.batchId) {
      throw new Error('Không tìm thấy ca giao.');
    }
    if (batch.status === SHIFT_STATUS.VOIDED) {
      throw new Error(`Ca giao ${batch.batchId} đã bị hủy/vô hiệu, không thể xác nhận hoàn thành.`);
    }

    const recordMap = new Map();
    for (const r of records || []) {
      if (r && r.recordKey) recordMap.set(r.recordKey, r);
    }
    const evalShift = evaluateSingleDeliveryShift(batch, recordMap);
    if (evalShift.unresolvedCount > 0) {
      const missingNos = evalShift.unresolvedRecords.map((r) => r.refNo).filter(Boolean);
      const err = new Error(
        `Không thể hoàn thành ca ${batch.batchId}: còn ${evalShift.unresolvedCount} đơn chưa báo đủ kết quả${missingNos.length > 0 ? ` (${missingNos.join(', ')})` : ''}.`
      );
      err.code = 'SHIFT_HAS_UNRESOLVED_ORDERS';
      err.payload = { batchId: batch.batchId, unresolvedRefNos: missingNos, unresolvedCount: evalShift.unresolvedCount };
      throw err;
    }

    const ts = now || new Date().toISOString();
    const nextBatch = cloneRecord(batch);
    const revBefore = Number(nextBatch.revision || 1);

    if (evalShift.canVoidEmpty) {
      nextBatch.status = SHIFT_STATUS.VOIDED;
      nextBatch.voidedAt = ts;
      nextBatch.voidedBy = validActor;
      nextBatch.voidReason = note ? String(note).trim() : 'Tất cả đơn trong ca đã hủy hoặc hoàn tác bàn giao';
      nextBatch.revision = revBefore + 1;

      const event = {
        eventId: eventId || createId('evt'),
        operationId: operationId || createId('op'),
        recordKey: (batch.recordKeys && batch.recordKeys[0]) || batch.batchId,
        type: EVENT_TYPES.VOID_DELIVERY_SHIFT,
        actor: validActor,
        timestamp: ts,
        reason: nextBatch.voidReason,
        revisionBefore: revBefore,
        revisionAfter: nextBatch.revision,
        payload: {
          batchId: batch.batchId,
          cancelledCount: evalShift.cancelledCount
        }
      };
      return { batch: nextBatch, event, voided: true };
    }

    nextBatch.status = SHIFT_STATUS.COMPLETED;
    nextBatch.completedAt = ts;
    nextBatch.completedBy = validActor;
    nextBatch.completedNote = note ? String(note).trim() : '';
    nextBatch.completedSource = 'user_confirmed';
    nextBatch.revision = revBefore + 1;

    const event = {
      eventId: eventId || createId('evt'),
      operationId: operationId || createId('op'),
      recordKey: (batch.recordKeys && batch.recordKeys[0]) || batch.batchId,
      type: EVENT_TYPES.COMPLETE_DELIVERY_SHIFT,
      actor: validActor,
      timestamp: ts,
      note: nextBatch.completedNote,
      revisionBefore: revBefore,
      revisionAfter: nextBatch.revision,
      payload: {
        batchId: batch.batchId,
        handedOverAt: batch.handedOverAt || '',
        completedAt: ts,
        resolvedCount: evalShift.resolvedCount,
        cancelledCount: evalShift.cancelledCount,
        recordKeys: Array.isArray(batch.recordKeys) ? batch.recordKeys : [],
        refNos: Array.isArray(batch.refNos) ? batch.refNos : []
      }
    };

    return { batch: nextBatch, event, voided: false };
  }

  return {
    SCHEMA_VERSION,
    MISA_STATUS,
    GOODS_CUSTODY,
    HANDOVER_STATUS,
    SHIFT_STATUS,
    EVENT_TYPES,
    FILTER_KEYS,
    normalizeFilterKey,
    createId,
    escapeHtml,
    escapeCsvCell,
    assertValidReason,
    formatVndInput,
    parseVndAmount,
    computeShippingTotals,
    isRecipientComplete,
    normalizeOptionalRecipient,
    validateShippingConfig,
    validateRecordShippingConfig,
    buildRecordKey,
    assertValidTenant,
    assertNonNegativeInteger,
    assertLineInvariants,
    computeLineDerived,
    getMisaStatus,
    getGoodsCustody,
    getHandoverStatus,
    computeRecordSummary,
    computeDeliverySummary,
    evaluateSingleDeliveryShift,
    evaluateDeliveryShiftState,
    completeDeliveryShift,
    matchesFilter,
    computeFilterCounts,
    unwrapMisaInvoiceData,
    normalizeMisaInvoiceData,
    createTrackingRecord,
    handoverRecordToShipper,
    undoHandover,
    observeCancelRequest,
    confirmCancel,
    confirmGoodsCustody,
    updateRecordRecipient,
    updateRecordShippingInfo,
    reportLineOutcomes,
    markAllAccepted,
    receiveReturnForRecord,
    confirmRestock,
    adjustLineQuantities,
    reconcileWithMisaSnapshot,
    applyMisaRefreshSnapshot,
    computeMisaSnapshotDiff,
    markShopHandledExchange,
    applyMisaAmendmentVerified,
    validateBackupPayload,
    generatePendingCsv
  };
});
