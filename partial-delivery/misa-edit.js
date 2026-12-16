// partial-delivery/misa-edit.js
// Dedicated adapter/DTO/envelope module for updating MISA invoice when customer accepts partial delivery.
// Pure functions: no DOM, no hardcoded tokens/IDs/prices, fail-closed on unverified fields.

(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    const Domain = require('./domain.js');
    module.exports = factory(Domain);
  } else {
    root.PartialDeliveryMisaEdit = factory(root.PartialDeliveryDomain);
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (Domain) {
  'use strict';

  const MISA_EDIT_CAPABILITIES = Object.freeze({
    previewVerified: true,
    readVerifySupported: true,
    catalogSearchVerified: false,
    qtyReduceVerified: false,
    addLineVerified: false,
    deleteLineVerified: false,
    liveWriteVerified: false,
    missingMappingReason:
      'Chưa đủ bằng chứng SAInvoice/getdetail trước & sau khi sửa để khẳng định quy tắc tính các trường legacy trên MISA (TotalQuantity, BillPayAmount, CashAmountFinish, RemainAmount, CustomerReturnAmount) và schema thêm/xóa dòng. Tạm khóa gửi trực tiếp trên POS; vui lòng sửa hóa đơn trực tiếp trên MISA.',
    missingCatalogReason:
      'Chưa quan sát được API tìm kiếm danh mục hàng hóa MISA (InventoryItemID/UnitID/UnitPrice) trong phiên hiện tại nên chưa thể tìm/thêm sản phẩm mới từ bảng.',
    missingAddDeleteReason:
      'Chưa có bằng chứng API save-sync và getdetail cho thao tác thêm dòng mới hoặc xóa dòng (EditMode/metadata); tạm khóa ghi MISA cho thêm/xóa dòng.'
  });

  const OUTBOX_STATUS = Object.freeze({
    PREPARED: 'prepared',
    SENDING: 'sending',
    REMOTE_UNCERTAIN: 'remote_uncertain',
    REMOTE_SUCCEEDED_PENDING_VERIFY: 'remote_succeeded_pending_verify',
    VERIFIED: 'verified',
    FAILED: 'failed'
  });

  function num(v) {
    const n = Number(v);
    return Number.isFinite(n) ? n : NaN;
  }

  /**
   * Unified read-model normalizer for SAInvoice/getdetail responses.
   * Handles FooterSAInvoiceDetail as array, object, or flat top-level object,
   * and payments as SAInvoicePayment (singular) or SAInvoicePayments (plural).
   */
  function normalizeMisaReadDetail(misaDetail) {
    if (!misaDetail || typeof misaDetail !== 'object') return null;
    const footer = Array.isArray(misaDetail.FooterSAInvoiceDetail)
      ? (misaDetail.FooterSAInvoiceDetail[0] || {})
      : (misaDetail.FooterSAInvoiceDetail && typeof misaDetail.FooterSAInvoiceDetail === 'object'
          ? misaDetail.FooterSAInvoiceDetail
          : misaDetail);
    const details = Array.isArray(misaDetail.SAInvoiceDetails)
      ? misaDetail.SAInvoiceDetails
      : (Array.isArray(misaDetail.details) ? misaDetail.details : []);
    const payments = Array.isArray(misaDetail.SAInvoicePayment)
      ? misaDetail.SAInvoicePayment
      : (Array.isArray(misaDetail.SAInvoicePayments) ? misaDetail.SAInvoicePayments : []);

    const pick = (k) => (footer[k] !== undefined ? footer[k] : misaDetail[k]);

    return {
      footer,
      details,
      payments,
      refId: String(pick('RefID') || pick('refId') || '').trim(),
      refNo: String(pick('RefNo') || pick('refNo') || '').trim(),
      branchId: String(pick('BranchID') || pick('branchId') || '').trim(),
      editVersion: pick('EditVersion') !== undefined && pick('EditVersion') !== null ? String(pick('EditVersion')).trim() : '',
      paymentStatus: pick('PaymentStatus') !== undefined && pick('PaymentStatus') !== null && pick('PaymentStatus') !== '' ? num(pick('PaymentStatus')) : null,
      refDate: pick('RefDate') || pick('CreateInvoiceDate') || '',
      refTime: pick('RefTime') || pick('RefDate') || '',
      customerId: String(pick('CustomerID') || '').trim(),
      customerName: String(pick('CustomerName') || '').trim(),
      totalItemAmount: num(pick('TotalItemAmount') !== undefined ? pick('TotalItemAmount') : pick('TotalAmount')),
      totalAmount: num(pick('TotalAmount')),
      discountRate: pick('DiscountRate'),
      discountAmount: pick('DiscountAmount'),
      totalItemDiscountAmount: pick('TotalItemDiscountAmount'),
      totalDiscountAmount: pick('TotalDiscountAmount'),
      vatAmount: pick('VATAmount'),
      deliveryAmount: pick('DeliveryAmount'),
      depositAmount: pick('DepositAmount'),
      voucherAmount: pick('VoucherAmount'),
      pointAmount: pick('PointAmount'),
      debitAmount: pick('DebitAmount'),
      cardAmount: pick('CardAmount'),
      totalAmountReturn: pick('TotalAmountReturn'),
      isDebit: pick('IsDebit') === true,
      isApplyTax: pick('IsApplyTax') === true,
      failedOrReturnBill: pick('FailedOrReturnBill') === true
    };
  }

  function extractBeforeSnapshot(misaDetail) {
    const norm = normalizeMisaReadDetail(misaDetail);
    if (!norm) return null;
    return {
      refId: norm.refId,
      refNo: norm.refNo,
      branchId: norm.branchId,
      editVersion: norm.editVersion,
      totalAmount: norm.totalAmount,
      totalItemAmount: norm.totalItemAmount,
      lines: norm.details.map((d) => ({
        lineId: String((d && d.RefDetailID) || '').trim(),
        inventoryItemId: String((d && d.InventoryItemID) || '').trim(),
        skuCode: String((d && d.SKUCode) || '').trim(),
        itemName: String((d && d.InventoryItemName) || ''),
        unitId: String((d && d.UnitID) || '').trim(),
        unitName: String((d && d.UnitName) || ''),
        quantity: num(d && d.Quantity),
        unitPrice: num(d && d.UnitPrice),
        amount: num(d && d.Amount),
        totalAmount: num(d && d.TotalAmount),
        quantityReturned: num(d && d.QuantityReturned)
      })),
      payments: norm.payments.map((p) => ({
        paymentId: String((p && p.SAInvoicePaymentID) || '').trim(),
        paymentType: num(p && p.PaymentType),
        paymentName: String((p && p.PaymentName) || ''),
        amount: num(p && p.Amount)
      }))
    };
  }

  /**
   * Validate whether the invoice and requested partial-delivery update fall strictly inside
   * the verified support envelope (1 line, qty >= 1, 1 cash payment, no discount/VAT/lot/serial/combo/debit).
   */
  function evaluateEditSupportEnvelope({ record, misaDetail, updates, tenant }) {
    const reasons = [];
    if (!record) {
      reasons.push('Thiếu hồ sơ theo dõi local.');
      return { supported: false, reasons, beforeSnapshot: null, intendedAfter: null, preview: null };
    }
    if (Domain.getMisaStatus(record) === Domain.MISA_STATUS.CANCELLED) {
      reasons.push('Hóa đơn đã hủy trên MISA, không được sửa.');
      return { supported: false, reasons, beforeSnapshot: null, intendedAfter: null, preview: null };
    }
    if (!misaDetail || typeof misaDetail !== 'object') {
      reasons.push('Chưa đọc được dữ liệu hóa đơn hiện tại từ MISA (getdetail).');
      return { supported: false, reasons, beforeSnapshot: null, intendedAfter: null, preview: null };
    }

    const norm = normalizeMisaReadDetail(misaDetail);
    const beforeSnapshot = extractBeforeSnapshot(misaDetail);
    if (tenant) {
      if (record.companyCode !== tenant.companyCode || record.branchId !== tenant.branchId) {
        reasons.push('Hồ sơ không thuộc công ty/chi nhánh hiện tại.');
      }
      if (beforeSnapshot.branchId && beforeSnapshot.branchId !== tenant.branchId) {
        reasons.push(`Chi nhánh trên MISA (${beforeSnapshot.branchId}) không khớp chi nhánh hiện tại (${tenant.branchId}).`);
      }
    }
    if (beforeSnapshot.refId !== record.refId || beforeSnapshot.refNo !== record.refNo) {
      reasons.push(`Mã hóa đơn trên MISA (${beforeSnapshot.refNo}) không khớp hồ sơ (${record.refNo}).`);
    }
    if (!beforeSnapshot.editVersion) {
      reasons.push('Thiếu EditVersion từ dữ liệu MISA đọc về.');
    }

    const details = norm.details;
    const payments = norm.payments;

    if (details.length !== 1) {
      reasons.push(`Hiện chỉ hỗ trợ hóa đơn 1 dòng hàng (hóa đơn này có ${details.length} dòng). Vui lòng sửa trực tiếp trên MISA.`);
    }
    if (!Array.isArray(updates) || updates.length !== (record.lines || []).length) {
      reasons.push('Cần có kết quả đầy đủ cho tất cả các dòng trên đơn.');
    }
    if (payments.length !== 1 || Number(payments[0].PaymentType) !== 1) {
      reasons.push('Hiện chỉ hỗ trợ hóa đơn 1 phương thức thanh toán Tiền mặt. Vui lòng sửa trực tiếp trên MISA.');
    }

    const zeroMustFields = [
      ['DiscountRate', norm.discountRate],
      ['DiscountAmount', norm.discountAmount],
      ['TotalItemDiscountAmount', norm.totalItemDiscountAmount],
      ['TotalDiscountAmount', norm.totalDiscountAmount],
      ['VATAmount', norm.vatAmount],
      ['DeliveryAmount', norm.deliveryAmount],
      ['DepositAmount', norm.depositAmount],
      ['VoucherAmount', norm.voucherAmount],
      ['PointAmount', norm.pointAmount],
      ['DebitAmount', norm.debitAmount],
      ['CardAmount', norm.cardAmount],
      ['TotalAmountReturn', norm.totalAmountReturn]
    ];
    for (const [field, val] of zeroMustFields) {
      if (val !== undefined && val !== null && Number(val) !== 0) {
        reasons.push(`Hóa đơn có ${field} ≠ 0 (${val}) ngoài phạm vi hỗ trợ. Vui lòng sửa trực tiếp trên MISA.`);
      }
    }
    if (norm.isDebit || norm.isApplyTax || norm.failedOrReturnBill) {
      reasons.push('Hóa đơn có cờ công nợ/thuế/đã trả hàng ngoài phạm vi hỗ trợ. Vui lòng sửa trực tiếp trên MISA.');
    }

    let intendedAfter = null;
    let preview = null;

    if (details.length === 1 && Array.isArray(updates) && updates.length === 1) {
      const d = details[0];
      const u = updates[0];
      const origLine = (record.lines || []).find((l) => l.lineId === u.lineId);

      if (!origLine || String(d.RefDetailID || '').trim() !== origLine.lineId) {
        reasons.push('RefDetailID dòng hàng trên MISA không khớp dòng theo dõi local.');
      }
      if (!origLine || String(d.SKUCode || '').trim() !== origLine.skuCode) {
        reasons.push('SKU dòng hàng trên MISA không khớp dòng theo dõi local.');
      }
      if (d.IsUseLotNo === true || d.IsUseSerial === true || Number(d.ComboQuantity || 0) > 0 || d.IsRowHasPromotion === true) {
        reasons.push('Dòng hàng có quản lý lô/serial/combo/khuyến mãi ngoài phạm vi hỗ trợ. Vui lòng sửa trực tiếp trên MISA.');
      }
      if (Number(d.QuantityReturned || 0) !== 0) {
        reasons.push('Hóa đơn đã có số lượng trả trước đó (QuantityReturned ≠ 0). Vui lòng sửa trực tiếp trên MISA.');
      }
      if (Number(d.DiscountRate || 0) !== 0 || Number(d.DiscountAmount || 0) !== 0) {
        reasons.push('Dòng hàng có chiết khấu/giảm giá ngoài phạm vi hỗ trợ. Vui lòng sửa trực tiếp trên MISA.');
      }

      const origQty = num(d.Quantity);
      const unitPrice = num(d.UnitPrice);
      const lineAmt = num(d.Amount);
      const lineTotalAmt = num(d.TotalAmount);
      const hdrItemAmt = norm.totalItemAmount;
      const hdrTotalAmt = norm.totalAmount;
      const payAmt = payments.length === 1 ? num(payments[0].Amount) : NaN;

      if (!Number.isInteger(origQty) || origQty <= 1) {
        reasons.push(`Số lượng trên MISA (${origQty}) không thể giảm giao 1 phần (>= 1 và < số gốc).`);
      }
      if (
        !Number.isFinite(unitPrice) ||
        unitPrice < 0 ||
        unitPrice * origQty !== lineAmt ||
        lineAmt !== lineTotalAmt ||
        lineTotalAmt !== hdrItemAmt ||
        hdrItemAmt !== hdrTotalAmt ||
        hdrTotalAmt !== payAmt
      ) {
        reasons.push('Tổng tiền dòng/hóa đơn/thanh toán trên MISA không khớp quy tắc đơn giản (đơn giá × số lượng). Không tự đoán giá.');
      }

      const targetAcceptedQty = Number(u.acceptedQty);
      const targetReturnQty = Number(u.returnExpectedQty);
      if (!Number.isInteger(targetAcceptedQty) || !Number.isInteger(targetReturnQty)) {
        reasons.push('Số lượng khách nhận / cần trả phải là số nguyên.');
      } else {
        if (targetAcceptedQty < 1) {
          reasons.push('Không hỗ trợ giảm số lượng về 0 hoặc xóa dòng qua API. Vui lòng xử lý trực tiếp trên MISA.');
        }
        if (targetReturnQty <= 0) {
          reasons.push('Không có hàng trả lại (returnExpectedQty <= 0), không cần sửa hóa đơn MISA.');
        }
        if (origLine && targetAcceptedQty + targetReturnQty !== origLine.sentQty) {
          reasons.push('Cần báo kết quả đầy đủ trên dòng (Khách nhận + Cần trả = SL gửi).');
        }
        if (Number.isInteger(origQty) && targetAcceptedQty >= origQty) {
          reasons.push('Số lượng giữ lại phải nhỏ hơn số lượng hiện tại trên MISA.');
        }
      }

      if (reasons.length === 0) {
        const nextAmount = unitPrice * targetAcceptedQty;
        intendedAfter = {
          refId: beforeSnapshot.refId,
          refNo: beforeSnapshot.refNo,
          totalAmount: nextAmount,
          totalItemAmount: nextAmount,
          lines: [
            {
              lineId: beforeSnapshot.lines[0].lineId,
              skuCode: beforeSnapshot.lines[0].skuCode,
              itemName: beforeSnapshot.lines[0].itemName,
              quantity: targetAcceptedQty,
              unitPrice,
              amount: nextAmount,
              totalAmount: nextAmount
            }
          ],
          payments: [
            {
              paymentId: beforeSnapshot.payments[0].paymentId,
              paymentType: 1,
              amount: nextAmount
            }
          ]
        };

        const sc = record.shippingConfig || null;
        preview = {
          refNo: beforeSnapshot.refNo,
          refId: beforeSnapshot.refId,
          editVersion: beforeSnapshot.editVersion,
          skuCode: beforeSnapshot.lines[0].skuCode,
          itemName: beforeSnapshot.lines[0].itemName,
          originalQty: origQty,
          newQty: targetAcceptedQty,
          returnQty: targetReturnQty,
          originalTotalAmount: hdrTotalAmt,
          newTotalAmount: nextAmount,
          deliveryCod: sc && sc.totalCod !== null && sc.totalCod !== undefined ? Number(sc.totalCod) : null
        };
      }
    }

    return {
      supported: reasons.length === 0,
      reasons,
      beforeSnapshot,
      intendedAfter,
      preview
    };
  }

  /**
   * Build a whitelisted SAInvoice/save-sync DTO from verified MISA getdetail data.
   * Never spreads raw getdetail blindly and never copies EditVersion/tokens from static samples.
   */
  const MISA_WRITE_DISABLED_MSG =
    'Extension không ghi sửa trực tiếp lên MISA. Vui lòng sửa hóa đơn trên giao diện MISA rồi bấm "Cập nhật từ MISA".';

  function buildEditSaveSyncDto() {
    throw new Error(MISA_WRITE_DISABLED_MSG);
  }

  function compareSnapshot(actualDetail, target) {
    const norm = normalizeMisaReadDetail(actualDetail);
    if (!norm || !target) return false;
    const actualLines = norm.details;
    const actualPays = norm.payments;
    if (norm.refId !== target.refId) return false;
    if (norm.refNo !== target.refNo) return false;
    if (norm.totalAmount !== num(target.totalAmount)) return false;
    if (actualLines.length !== target.lines.length) return false;
    for (let i = 0; i < target.lines.length; i += 1) {
      const tl = target.lines[i];
      const al = actualLines.find((x) => String((x && x.RefDetailID) || '').trim() === tl.lineId);
      if (!al) return false;
      if (String((al.SKUCode) || '').trim() !== tl.skuCode) return false;
      if (num(al.Quantity) !== num(tl.quantity)) return false;
      if (num(al.TotalAmount) !== num(tl.totalAmount)) return false;
    }
    if (actualPays.length !== target.payments.length) return false;
    for (let i = 0; i < target.payments.length; i += 1) {
      const tp = target.payments[i];
      const ap = actualPays[i];
      if (!ap || num(ap.PaymentType) !== num(tp.paymentType)) return false;
      if (num(ap.Amount) !== num(tp.amount)) return false;
    }
    return true;
  }

  /**
   * Compare a fresh MISA getdetail readResult against beforeSnapshot and intendedAfter.
   */
  function compareReadbackWithTarget({ readResult, beforeSnapshot, intendedAfter }) {
    if (!readResult || readResult.status === 'error') {
      return {
        outcome: 'read_error',
        message: (readResult && readResult.message) || 'Không đọc lại được hóa đơn từ MISA.'
      };
    }
    if (readResult.status === 'not_found' || !readResult.data) {
      return {
        outcome: 'not_found',
        message: 'Không tìm thấy hóa đơn khi đọc lại từ MISA.'
      };
    }
    const d = readResult.data;
    if (compareSnapshot(d, intendedAfter)) {
      return {
        outcome: 'matched_intended',
        actualSnapshot: extractBeforeSnapshot(d)
      };
    }
    if (compareSnapshot(d, beforeSnapshot)) {
      return {
        outcome: 'matched_before',
        actualSnapshot: extractBeforeSnapshot(d)
      };
    }
    return {
      outcome: 'conflict',
      actualSnapshot: extractBeforeSnapshot(d),
      message: 'Dữ liệu hiện tại trên MISA khác cả bản trước khi gửi lẫn bản dự kiến (có thể đã bị sửa ở nơi khác).'
    };
  }

  function createEditorDraft(misaDetail) {
    const snap = extractBeforeSnapshot(misaDetail);
    if (!snap) throw new Error('Không đọc được dữ liệu hóa đơn MISA để mở trình sửa.');
    return {
      refId: snap.refId,
      refNo: snap.refNo,
      branchId: snap.branchId,
      editVersion: snap.editVersion,
      beforeTotal: snap.totalAmount,
      lines: snap.lines.map((l, idx) => ({
        rowKey: l.lineId || `orig_${idx}`,
        lineId: l.lineId,
        inventoryItemId: l.inventoryItemId,
        skuCode: l.skuCode,
        itemName: l.itemName,
        unitId: l.unitId,
        unitName: l.unitName,
        unitPrice: Number.isFinite(l.unitPrice) ? l.unitPrice : 0,
        originalQty: Number.isFinite(l.quantity) ? l.quantity : 0,
        qty: Number.isFinite(l.quantity) ? l.quantity : 0,
        deleted: false,
        isNew: false
      }))
    };
  }

  function setDraftLineQty(draft, rowKey, nextQty) {
    const qty = Number(nextQty);
    if (!Number.isInteger(qty) || qty < 1) {
      throw new Error('Số lượng sản phẩm phải là số nguyên dương (>= 1).');
    }
    const next = JSON.parse(JSON.stringify(draft));
    const line = next.lines.find((l) => l.rowKey === rowKey);
    if (!line) throw new Error('Không tìm thấy dòng sản phẩm trong draft.');
    if (line.deleted) throw new Error('Dòng sản phẩm đang ở trạng thái Đã bỏ.');
    line.qty = qty;
    return next;
  }

  function deleteDraftLine(draft, rowKey) {
    const next = JSON.parse(JSON.stringify(draft));
    const idx = next.lines.findIndex((l) => l.rowKey === rowKey);
    if (idx < 0) throw new Error('Không tìm thấy dòng sản phẩm cần bỏ.');
    if (next.lines[idx].isNew) {
      next.lines.splice(idx, 1);
    } else {
      next.lines[idx].deleted = true;
    }
    return next;
  }

  function undoDeleteDraftLine(draft, rowKey) {
    const next = JSON.parse(JSON.stringify(draft));
    const line = next.lines.find((l) => l.rowKey === rowKey);
    if (!line) throw new Error('Không tìm thấy dòng sản phẩm để hoàn tác.');
    line.deleted = false;
    return next;
  }

  function addDraftCatalogItem(draft, catalogItem) {
    if (!catalogItem || typeof catalogItem !== 'object') {
      throw new Error('Thiếu thông tin sản phẩm từ danh mục MISA.');
    }
    const inventoryItemId = String(catalogItem.InventoryItemID || catalogItem.inventoryItemId || '').trim();
    const skuCode = String(catalogItem.SKUCode || catalogItem.skuCode || '').trim();
    const itemName = String(catalogItem.InventoryItemName || catalogItem.itemName || '').trim();
    const unitId = String(catalogItem.UnitID || catalogItem.unitId || '').trim();
    const unitName = String(catalogItem.UnitName || catalogItem.unitName || '').trim();
    const unitPrice = Number(catalogItem.UnitPrice !== undefined ? catalogItem.UnitPrice : catalogItem.unitPrice);

    if (!inventoryItemId || !skuCode || !Number.isFinite(unitPrice) || unitPrice <= 0) {
      throw new Error('Sản phẩm thêm mới phải có đủ InventoryItemID, SKUCode và Đơn giá hợp lệ từ danh mục MISA.');
    }
    const qty = catalogItem.qty !== undefined ? Number(catalogItem.qty) : 1;
    if (!Number.isInteger(qty) || qty < 1) {
      throw new Error('Số lượng thêm mới phải là số nguyên dương (>= 1).');
    }

    const next = JSON.parse(JSON.stringify(draft));
    next.lines.push({
      rowKey: Domain.createId('new_line'),
      lineId: null,
      inventoryItemId,
      skuCode,
      itemName: itemName || skuCode,
      unitId,
      unitName,
      unitPrice,
      originalQty: 0,
      qty,
      deleted: false,
      isNew: true
    });
    return next;
  }

  function computeDraftDiff(draft) {
    const lines = (draft && draft.lines) || [];
    const activeLines = lines.filter((l) => !l.deleted);
    const deletedLines = lines.filter((l) => l.deleted && !l.isNew);
    const addedLines = activeLines.filter((l) => l.isNew);
    const modifiedQtyLines = activeLines.filter((l) => !l.isNew && l.qty !== l.originalQty);
    const reducedLines = modifiedQtyLines.filter((l) => l.qty < l.originalQty);
    const increasedLines = modifiedQtyLines.filter((l) => l.qty > l.originalQty);

    const beforeTotal = Number.isFinite(Number(draft && draft.beforeTotal))
      ? Number(draft.beforeTotal)
      : lines.filter((l) => !l.isNew).reduce((s, l) => s + l.unitPrice * l.originalQty, 0);
    const afterTotal = activeLines.reduce((s, l) => s + l.unitPrice * l.qty, 0);

    return {
      activeLines,
      deletedLines,
      addedLines,
      modifiedQtyLines,
      reducedLines,
      increasedLines,
      hasChanges: deletedLines.length > 0 || addedLines.length > 0 || modifiedQtyLines.length > 0,
      isEmptyInvoice: activeLines.length === 0,
      beforeTotal,
      afterTotal,
      deltaTotal: afterTotal - beforeTotal
    };
  }

  function evaluateDraftSupportEnvelope({ record, misaDetail, draft, tenant, capabilities }) {
    const caps = capabilities || MISA_EDIT_CAPABILITIES;
    const diff = computeDraftDiff(draft);
    if (!diff.hasChanges) {
      return {
        supported: false,
        canSubmit: false,
        reasons: ['Chưa có thay đổi nào so với hóa đơn hiện tại trên MISA.'],
        diff
      };
    }
    if (diff.isEmptyInvoice) {
      return {
        supported: false,
        canSubmit: false,
        reasons: ['Không thể xóa hết sản phẩm thành hóa đơn rỗng. Nếu hủy cả đơn, vui lòng hủy trực tiếp trên MISA.'],
        diff
      };
    }

    const reasons = [];
    if (diff.addedLines.length > 0 && !caps.addLineVerified) {
      reasons.push(caps.missingAddDeleteReason || MISA_EDIT_CAPABILITIES.missingAddDeleteReason);
    }
    if (diff.deletedLines.length > 0 && !caps.deleteLineVerified) {
      reasons.push(caps.missingAddDeleteReason || MISA_EDIT_CAPABILITIES.missingAddDeleteReason);
    }
    if (diff.increasedLines.length > 0 && !caps.addLineVerified) {
      reasons.push('Chưa có bằng chứng API tăng số lượng vượt mức gốc trên hóa đơn đã thanh toán; vui lòng sửa trực tiếp trên MISA.');
    }

    // If only quantity reductions on existing lines, validate against strict single-line envelope
    if (diff.addedLines.length === 0 && diff.deletedLines.length === 0 && diff.increasedLines.length === 0 && diff.reducedLines.length > 0) {
      const updates = (record.lines || []).map((orig) => {
        const dl = diff.activeLines.find((x) => x.lineId === orig.lineId);
        const keptQty = dl ? dl.qty : orig.sentQty;
        return {
          lineId: orig.lineId,
          acceptedQty: keptQty,
          returnExpectedQty: Math.max(0, orig.sentQty - keptQty)
        };
      });
      const env = evaluateEditSupportEnvelope({ record, misaDetail, updates, tenant });
      if (!env.supported) {
        reasons.push(...env.reasons);
      }
      if (!caps.liveWriteVerified) {
        reasons.push(caps.missingMappingReason || MISA_EDIT_CAPABILITIES.missingMappingReason);
      }
      return {
        supported: env.supported && reasons.length === 0,
        canSubmit: env.supported && Boolean(caps.liveWriteVerified) && reasons.length === 0,
        reasons: Array.from(new Set(reasons)),
        diff,
        env
      };
    }

    return {
      supported: false,
      canSubmit: false,
      reasons: Array.from(new Set(reasons)),
      diff,
      env: null
    };
  }

  function createMisaAmendmentCoordinator({
    repo,
    readInvoiceDetail,
    searchInvoicesByCode,
    getCurrentTenant,
    getCurrentActor,
    capabilities
  }) {
    const caps = capabilities || MISA_EDIT_CAPABILITIES;
    const inFlightRefIds = new Set();

    async function refreshRecordFromMisa({ recordKey, expectedRevision, opId }) {
      const existingData = await repo.getRecordWithEvents(recordKey);
      const record = existingData && existingData.record;
      if (!record) throw new Error('Không tìm thấy hồ sơ local.');
      if (expectedRevision !== undefined && record.revision !== expectedRevision) {
        throw new Error(`Hồ sơ đã thay đổi ở nơi khác (v${record.revision} ≠ v${expectedRevision}). Vui lòng tải lại.`);
      }
      const lockKey = record.refId || record.recordKey;
      if (inFlightRefIds.has(lockKey)) {
        throw new Error(`Đang đọc hóa đơn ${record.refNo} từ MISA, vui lòng đợi.`);
      }
      inFlightRefIds.add(lockKey);

      try {
        const tenant = getCurrentTenant ? getCurrentTenant() : { companyCode: record.companyCode, branchId: record.branchId };
        if (record.companyCode !== tenant.companyCode || record.branchId !== tenant.branchId) {
          throw new Error('Hồ sơ không thuộc công ty/chi nhánh hiện tại.');
        }
        if (!readInvoiceDetail) {
          return { ok: false, status: 'error', message: 'Chưa kết nối API đọc hóa đơn MISA (SAInvoice/getdetail).' };
        }

        let targetRefId = record.refId ? String(record.refId).trim() : '';
        if (!targetRefId) {
          if (!searchInvoicesByCode) {
            return { ok: false, status: 'error', message: 'Hồ sơ thiếu RefID và chưa có API tra cứu danh sách hóa đơn MISA.' };
          }
          const list = await searchInvoicesByCode({ query: record.refNo });
          const exact = (Array.isArray(list) ? list : []).filter((inv) => {
            const rNo = String((inv && (inv.refNo || inv.RefNo)) || '').trim();
            const bId = String((inv && (inv.branchId || inv.BranchID)) || '').trim();
            return rNo === record.refNo && (!bId || bId === tenant.branchId);
          });
          if (exact.length === 0) {
            return { ok: false, status: 'not_found', message: `Không tìm thấy hóa đơn ${record.refNo} trên chi nhánh hiện tại.` };
          }
          if (exact.length > 1) {
            return {
              ok: false,
              status: 'ambiguous',
              message: `Tìm thấy ${exact.length} hóa đơn trùng số ${record.refNo} trên MISA, không tự chọn để tránh nhầm đơn.`
            };
          }
          targetRefId = String(exact[0].refId || exact[0].RefID || '').trim();
        }

        const readResult = await readInvoiceDetail({ refId: targetRefId });
        if (!readResult || readResult.status === 'error') {
          return {
            ok: false,
            status: 'error',
            message: (readResult && readResult.message) || 'Không đọc được hóa đơn từ MISA (lỗi mạng/phiên).'
          };
        }
        if (readResult.status === 'not_found' || !readResult.data) {
          return {
            ok: false,
            status: 'not_found',
            message: `Không tìm thấy hóa đơn ${record.refNo} trên MISA (giữ nguyên dữ liệu hiện tại).`
          };
        }

        const norm = normalizeMisaReadDetail(readResult.data);
        if (!norm || !norm.refId) {
          return { ok: false, status: 'error', message: 'Dữ liệu MISA đọc về không hợp lệ (thiếu RefID).' };
        }
        if (record.refId && norm.refId !== record.refId) {
          return { ok: false, status: 'mismatch', message: `RefID MISA (${norm.refId}) không khớp hồ sơ (${record.refId}).` };
        }
        if (record.refNo && norm.refNo && norm.refNo !== record.refNo) {
          return { ok: false, status: 'mismatch', message: `Số HĐ MISA (${norm.refNo}) không khớp hồ sơ (${record.refNo}).` };
        }
        if (norm.branchId && norm.branchId !== tenant.branchId) {
          return { ok: false, status: 'mismatch', message: `Chi nhánh MISA (${norm.branchId}) không khớp (${tenant.branchId}).` };
        }

        const actor = getCurrentActor ? getCurrentActor() : { name: 'Nhân viên', source: 'manual_input' };
        const res = await repo.refreshFromMisaSnapshot({
          recordKey: record.recordKey,
          expectedRevision: record.revision,
          misaDetail: readResult.data,
          actor,
          operationId: opId || Domain.createId('op_misa_refresh')
        });

        return {
          ok: true,
          status: 'refreshed',
          changed: !res.idempotentReplay && !res.alreadyExists,
          record: res.record
        };
      } finally {
        inFlightRefIds.delete(lockKey);
      }
    }

    async function preparePreview({ record, updates, expectedRevision }) {
      if (!record) throw new Error('Không tìm thấy hồ sơ.');
      if (expectedRevision !== undefined && record.revision !== expectedRevision) {
        throw new Error('Hồ sơ đã thay đổi, vui lòng tải lại.');
      }
      if (!readInvoiceDetail) {
        return {
          ok: false,
          reasons: ['Chưa kết nối API đọc hóa đơn MISA (SAInvoice/getdetail).'],
          preview: null,
          beforeSnapshot: null,
          intendedAfter: null,
          misaDetail: null,
          capabilities: caps
        };
      }
      const readResult = await readInvoiceDetail({ refId: record.refId });
      if (!readResult || readResult.status !== 'ok' || !readResult.data) {
        return {
          ok: false,
          reasons: [(readResult && readResult.message) || 'Không đọc được hóa đơn hiện tại từ MISA.'],
          preview: null,
          beforeSnapshot: null,
          intendedAfter: null,
          misaDetail: null,
          capabilities: caps
        };
      }
      const tenant = getCurrentTenant ? getCurrentTenant() : { companyCode: record.companyCode, branchId: record.branchId };
      const env = evaluateEditSupportEnvelope({
        record,
        misaDetail: readResult.data,
        updates,
        tenant
      });
      return {
        ok: env.supported,
        reasons: env.reasons,
        preview: env.preview,
        beforeSnapshot: env.beforeSnapshot,
        intendedAfter: env.intendedAfter,
        misaDetail: readResult.data,
        capabilities: caps
      };
    }

    async function checkAndVerifyOutbox({ opId }) {
      const outbox = await repo.getMisaOutbox(opId);
      if (!outbox) throw new Error('Không tìm thấy giao dịch outbox cần kiểm tra.');
      if (outbox.status === OUTBOX_STATUS.VERIFIED) {
        return { status: OUTBOX_STATUS.VERIFIED, outbox };
      }
      if (!readInvoiceDetail) {
        return {
          status: outbox.status,
          opId,
          message: 'Chưa có hàm đọc lại hóa đơn MISA.'
        };
      }

      const readResult = await readInvoiceDetail({ refId: outbox.refId });
      const cmp = compareReadbackWithTarget({
        readResult,
        beforeSnapshot: outbox.beforeSnapshot,
        intendedAfter: outbox.intendedAfter
      });

      if (cmp.outcome === 'read_error' || cmp.outcome === 'not_found') {
        return {
          status: outbox.status,
          opId,
          message: cmp.message
        };
      }

      if (cmp.outcome === 'matched_intended') {
        const ts = new Date().toISOString();
        const pendingEntry = {
          ...outbox,
          status: OUTBOX_STATUS.REMOTE_SUCCEEDED_PENDING_VERIFY,
          verifiedSnapshot: cmp.actualSnapshot,
          updatedAt: ts
        };
        await repo.saveMisaOutbox(pendingEntry);
        try {
          const committed = await repo.commitMisaAmendmentFromOutbox({
            opId,
            verifiedSnapshot: cmp.actualSnapshot,
            actor: getCurrentActor ? getCurrentActor() : outbox.actor
          });
          return {
            status: OUTBOX_STATUS.VERIFIED,
            opId,
            record: committed.record,
            outbox: committed.outbox
          };
        } catch (localErr) {
          return {
            status: OUTBOX_STATUS.REMOTE_SUCCEEDED_PENDING_VERIFY,
            opId,
            localCommitError: localErr.message,
            message: `MISA đã cập nhật thành công nhưng lưu local lỗi: ${localErr.message}. Bấm "Kiểm tra kết quả" để hoàn tất local (không gửi lại MISA).`
          };
        }
      }

      if (cmp.outcome === 'matched_before') {
        const failedEntry = {
          ...outbox,
          status: OUTBOX_STATUS.FAILED,
          lastError: 'Đọc lại MISA vẫn là phiên bản cũ (chưa ghi nhận thay đổi trên server).',
          updatedAt: new Date().toISOString()
        };
        await repo.saveMisaOutbox(failedEntry);
        return {
          status: OUTBOX_STATUS.FAILED,
          opId,
          outbox: failedEntry,
          message: failedEntry.lastError
        };
      }

      const conflictEntry = {
        ...outbox,
        status: OUTBOX_STATUS.FAILED,
        conflict: true,
        lastError: cmp.message,
        updatedAt: new Date().toISOString()
      };
      await repo.saveMisaOutbox(conflictEntry);
      return {
        status: OUTBOX_STATUS.FAILED,
        conflict: true,
        opId,
        outbox: conflictEntry,
        message: cmp.message
      };
    }

    async function executeAmendment() {
      throw new Error(MISA_WRITE_DISABLED_MSG);
    }

    async function loadEditor() {
      throw new Error(MISA_WRITE_DISABLED_MSG);
    }

    async function searchCatalog() {
      return { supported: false, items: [], reason: MISA_WRITE_DISABLED_MSG };
    }

    async function saveDraft() {
      throw new Error(MISA_WRITE_DISABLED_MSG);
    }

    return {
      refreshRecordFromMisa,
      preparePreview,
      executeAmendment,
      checkAndVerifyOutbox,
      loadEditor,
      searchCatalog,
      saveDraft
    };
  }

  return {
    MISA_EDIT_CAPABILITIES,
    OUTBOX_STATUS,
    normalizeMisaReadDetail,
    extractBeforeSnapshot,
    evaluateEditSupportEnvelope,
    buildEditSaveSyncDto,
    compareReadbackWithTarget,
    createEditorDraft,
    setDraftLineQty,
    deleteDraftLine,
    undoDeleteDraftLine,
    addDraftCatalogItem,
    computeDraftDiff,
    evaluateDraftSupportEnvelope,
    createMisaAmendmentCoordinator
  };
});
