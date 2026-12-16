const assert = require('assert');
const Domain = require('./partial-delivery/domain.js');
const Store = require('./partial-delivery/store.js');
const Adapter = require('./partial-delivery/misa-adapter.js');
const MisaEdit = require('./partial-delivery/misa-edit.js');

const TENANT = { companyCode: 'cobedenim', branchId: 'branch-edit-01' };
const ACTOR = { name: 'NV01', userId: 'u1', source: 'manual_input' };

function makeMisaDetail({ refId = 'ref-edit-1', refNo = 'HD-EDIT-1', qty = 2, unitPrice = 2700000, editVersion = 'VER-1', overrides = {} } = {}) {
  const total = qty * unitPrice;
  return {
    RefID: refId,
    RefNo: refNo,
    BranchID: TENANT.branchId,
    EditVersion: editVersion,
    RefDate: '2026-12-15T01:00:00.000Z',
    CustomerID: 'cust-1',
    CustomerName: 'CTV Test',
    TotalItemAmount: total,
    TotalAmount: total,
    DiscountRate: 0,
    DiscountAmount: 0,
    TotalItemDiscountAmount: 0,
    TotalDiscountAmount: 0,
    VATAmount: 0,
    DeliveryAmount: 0,
    DepositAmount: 0,
    VoucherAmount: 0,
    PointAmount: 0,
    DebitAmount: 0,
    CardAmount: 0,
    TotalAmountReturn: 0,
    IsDebit: false,
    IsApplyTax: false,
    FailedOrReturnBill: false,
    SAInvoiceDetails: [
      {
        RefDetailID: `${refId}-line-1`,
        RefID: refId,
        SortOrder: 1,
        SKUCode: 'SKU-TEST-L',
        RefDetailType: 1,
        InventoryItemName: 'Sản phẩm test',
        Quantity: qty,
        QuantityReturned: 0,
        UnitID: 'unit-1',
        InventoryItemType: 1,
        UnitPrice: unitPrice,
        Amount: total,
        TotalAmount: total,
        DiscountRate: 0,
        DiscountAmount: 0,
        UnitName: 'Chiếc',
        InventoryItemID: 'item-1',
        IsUseLotNo: false,
        IsUseSerial: false,
        ComboQuantity: 0,
        IsRowHasPromotion: false
      }
    ],
    SAInvoicePayments: [
      {
        SAInvoicePaymentID: `${refId}-pay-1`,
        RefID: refId,
        PaymentType: 1,
        PaymentName: 'Tiền mặt',
        Amount: total,
        CardName: 'Tiền mặt'
      }
    ],
    ...overrides
  };
}

function makeInvoiceForTracking(detail) {
  return {
    FooterSAInvoiceDetail: [
      {
        RefID: detail.RefID,
        RefNo: detail.RefNo,
        BranchID: detail.BranchID,
        TotalAmount: detail.TotalAmount
      }
    ],
    SAInvoiceDetails: detail.SAInvoiceDetails.map((d) => ({ ...d })),
    CustomerName: detail.CustomerName
  };
}

async function runTest(name, fn) {
  try {
    await fn();
    console.log(`✓ ${name}`);
  } catch (err) {
    console.error(`✗ ${name}`);
    console.error(err);
    process.exitCode = 1;
  }
}

async function main() {
  console.log('=== KIỂM THỬ KHÓA GHI MISA, OUTBOX RECOVERY & READ MODEL ===\n');

  await runTest('1. Khóa hoàn toàn đường ghi sửa MISA (buildEditSaveSyncDto, executeAmendment, loadEditor, saveDraft)', async () => {
    const repo = Store.createRepository(Store.createMemoryStorageEngine());
    const detail = makeMisaDetail();
    const created = await repo.createTracking({
      invoiceData: makeInvoiceForTracking(detail),
      tenant: TENANT,
      actor: ACTOR,
      operationId: 'c1'
    });

    assert.throws(() => MisaEdit.buildEditSaveSyncDto({}), /không ghi sửa trực tiếp lên MISA/);

    const coord = MisaEdit.createMisaAmendmentCoordinator({
      repo,
      readInvoiceDetail: async () => ({ status: 'ok', data: detail }),
      getCurrentTenant: () => TENANT,
      getCurrentActor: () => ACTOR
    });

    await assert.rejects(() => coord.executeAmendment({}), /không ghi sửa trực tiếp lên MISA/);
    await assert.rejects(() => coord.loadEditor({ record: created.record }), /không ghi sửa trực tiếp lên MISA/);
    await assert.rejects(() => coord.saveDraft({}), /không ghi sửa trực tiếp lên MISA/);
  });

  await runTest('2. Outbox cũ remote_uncertain chỉ đọc lại & hoàn tất local (không tự resend MISA)', async () => {
    const sharedState = Store.createMemoryStorageEngine()._state;
    const repo = Store.createRepository(Store.createMemoryStorageEngine(sharedState));
    const beforeDetail = makeMisaDetail({ qty: 2, editVersion: 'VER-1' });
    const afterDetail = makeMisaDetail({ qty: 1, editVersion: 'VER-2' });
    const created = await repo.createTracking({
      invoiceData: makeInvoiceForTracking(beforeDetail),
      tenant: TENANT,
      actor: ACTOR,
      operationId: 'c2'
    });

    const updates = [{ lineId: beforeDetail.SAInvoiceDetails[0].RefDetailID, acceptedQty: 1, returnExpectedQty: 1 }];
    const env = MisaEdit.evaluateEditSupportEnvelope({ record: created.record, misaDetail: beforeDetail, updates, tenant: TENANT });
    assert.strictEqual(env.supported, true);

    await repo.saveMisaOutbox({
      opId: 'legacy-op-1',
      tenant: TENANT,
      recordKey: created.record.recordKey,
      refId: beforeDetail.RefID,
      refNo: beforeDetail.RefNo,
      beforeSnapshot: env.beforeSnapshot,
      beforeEditVersion: 'VER-1',
      intendedAfter: env.intendedAfter,
      localOutcome: { updates, reason: 'Legacy outbox recovery' },
      status: MisaEdit.OUTBOX_STATUS.REMOTE_UNCERTAIN,
      actor: ACTOR,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    });

    const coord = MisaEdit.createMisaAmendmentCoordinator({
      repo: Store.createRepository(Store.createMemoryStorageEngine(sharedState)),
      readInvoiceDetail: async () => ({ status: 'ok', data: afterDetail }),
      getCurrentTenant: () => TENANT,
      getCurrentActor: () => ACTOR
    });

    const chkRes = await coord.checkAndVerifyOutbox({ opId: 'legacy-op-1' });
    assert.strictEqual(chkRes.status, MisaEdit.OUTBOX_STATUS.VERIFIED);
    assert.strictEqual(chkRes.record.lines[0].sentQty, 2);
    assert.strictEqual(chkRes.record.lines[0].acceptedQty, 1);
    assert.strictEqual(chkRes.record.lines[0].returnExpectedQty, 1);
  });

  await runTest('3. Interceptor save-sync thấy EditMode=2 (sửa đơn) không tạo record mới, không reset giỏ khác, không hiểu nhầm thành hủy', async () => {
    const toggleManager = Adapter.createDraftToggleManager();
    toggleManager.setShippingConfig('tab1', {
      sender: { name: 'CTV A', tel: '0901111111', address: '123 Đường ABC' },
      recipient: null,
      goodsCod: 500000,
      shippingFee: 30000,
      allowPartialDelivery: true
    });

    let createdCount = 0;
    let cancelCount = 0;
    const ctrl = Adapter.createAutoCaptureController({
      verified: true,
      toggleManager,
      savePendingIntent: async () => {},
      deletePendingIntent: async () => {},
      fetchInvoiceDetail: async () => null,
      createTrackingRecord: async () => { createdCount += 1; },
      observeCancelRequest: async () => { cancelCount += 1; },
      confirmCancel: async () => { cancelCount += 1; },
      getCurrentTenant: () => TENANT,
      getCurrentActor: () => ACTOR,
      getActiveDraftKey: () => 'tab1'
    });

    const reqRes = ctrl.handleSaveSyncRequest({
      requestId: 'req-edit-1',
      draftKey: 'tab1',
      parseFailed: false,
      companyCode: TENANT.companyCode,
      branchId: TENANT.branchId,
      isBatch: false,
      invoices: [
        {
          refId: 'ref-edit-existing',
          branchId: TENANT.branchId,
          editMode: 2,
          refType: 550,
          functionInvoice: 6,
          operationKind: 'create_or_upsert',
          details: [{ refDetailId: 'l1', skuCode: 'SKU-1', quantity: 1 }]
        }
      ]
    });

    assert.strictEqual(reqRes.shouldTrack, false);
    assert.strictEqual(reqRes.reason, 'EDIT_EXISTING_INVOICE');

    await ctrl.handleSaveSyncResponse({
      requestId: 'req-edit-1',
      httpStatus: 200,
      response: { parseFailed: false, code: 200, success: true, refNo: 'HD-EDIT-EXISTING' }
    });

    assert.strictEqual(createdCount, 0);
    assert.strictEqual(cancelCount, 0);
    assert.strictEqual(toggleManager.getState('tab1').enabled, true);
  });

  await runTest('4. Read-model normalizer hỗ trợ FooterSAInvoiceDetail (array & object) + SAInvoicePayment (số ít)', async () => {
    const baseDetail = makeMisaDetail({ refId: 'ref-gd-1', refNo: 'HD-GD-1', qty: 2, editVersion: 'VER-GD-1' });
    const getDetailArrayShape = {
      FooterSAInvoiceDetail: [
        {
          RefID: baseDetail.RefID,
          RefNo: baseDetail.RefNo,
          BranchID: baseDetail.BranchID,
          EditVersion: 'VER-GD-ARRAY',
          TotalItemAmount: baseDetail.TotalItemAmount,
          TotalAmount: baseDetail.TotalAmount
        }
      ],
      SAInvoiceDetails: baseDetail.SAInvoiceDetails,
      SAInvoicePayment: baseDetail.SAInvoicePayments
    };
    const snapArr = MisaEdit.extractBeforeSnapshot(getDetailArrayShape);
    assert.strictEqual(snapArr.refId, 'ref-gd-1');
    assert.strictEqual(snapArr.editVersion, 'VER-GD-ARRAY');
    assert.strictEqual(snapArr.payments.length, 1);

    const getDetailObjShape = {
      FooterSAInvoiceDetail: {
        RefID: baseDetail.RefID,
        RefNo: baseDetail.RefNo,
        BranchID: baseDetail.BranchID,
        EditVersion: 'VER-GD-OBJ',
        TotalAmount: baseDetail.TotalAmount
      },
      SAInvoiceDetails: baseDetail.SAInvoiceDetails,
      SAInvoicePayment: baseDetail.SAInvoicePayments
    };
    const snapObj = MisaEdit.extractBeforeSnapshot(getDetailObjShape);
    assert.strictEqual(snapObj.editVersion, 'VER-GD-OBJ');
  });
}

main();
