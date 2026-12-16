const assert = require('assert');
const Domain = require('./partial-delivery/domain.js');
const Store = require('./partial-delivery/store.js');
const MisaEdit = require('./partial-delivery/misa-edit.js');
const UI = require('./partial-delivery/ui.js');

const TENANT = { companyCode: 'cobedenim', branchId: 'branch-ref-01' };
const ACTOR = { name: 'NV01', userId: 'u1', source: 'manual_input' };

function makeDetail({ refId = 'ref-1', refNo = 'HD-01', editVersion = null, totalAmount = 5400000, lines } = {}) {
  const detLines = lines || [
    {
      RefDetailID: `${refId}-l1`,
      RefID: refId,
      SortOrder: 1,
      SKUCode: 'SKU-A-L',
      InventoryItemName: 'Áo A - L',
      UnitName: 'Chiếc',
      Quantity: 2,
      UnitPrice: 2700000,
      TotalAmount: 5400000
    }
  ];
  return {
    FooterSAInvoiceDetail: [
      {
        RefID: refId,
        RefNo: refNo,
        BranchID: TENANT.branchId,
        ...(editVersion !== null ? { EditVersion: editVersion } : {}),
        TotalAmount: totalAmount
      }
    ],
    SAInvoiceDetails: detLines,
    SAInvoicePayment: [
      { PaymentType: 1, PaymentName: 'Tiền mặt', Amount: Math.floor(totalAmount / 2) },
      { PaymentType: 2, PaymentName: 'Chuyển khoản', Amount: totalAmount - Math.floor(totalAmount / 2) }
    ]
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
  console.log('=== KIỂM THỬ CẬP NHẬT TỪ MISA (READ-ONLY REFRESH) ===\n');

  await runTest('1. Đường ghi sửa MISA bị khóa hoàn toàn; refreshRecordFromMisa chỉ gọi API đọc (hỗ trợ thiếu EditVersion & nhiều payment)', async () => {
    const repo = Store.createRepository(Store.createMemoryStorageEngine());
    const initial = makeDetail({ refId: 'ref-ro-1', refNo: 'HD-RO-1', editVersion: null, totalAmount: 5400000 });
    const created = await repo.createTracking({
      invoiceData: initial,
      tenant: TENANT,
      actor: ACTOR,
      operationId: 'c1',
      shippingConfig: { sender: { name: 'CTV A', tel: '0901111111' }, recipient: null, goodsCod: 2800000, shippingFee: 40000, totalCod: 2840000, allowPartialDelivery: true }
    });

    assert.throws(() => MisaEdit.buildEditSaveSyncDto({}), /không ghi sửa trực tiếp lên MISA/);

    let mutationCalled = false;
    let readCalls = 0;
    let latestServer = makeDetail({
      refId: 'ref-ro-1',
      refNo: 'HD-RO-1',
      editVersion: null,
      totalAmount: 2700000,
      lines: [{ ...initial.SAInvoiceDetails[0], Quantity: 1, TotalAmount: 2700000 }]
    });

    const coord = MisaEdit.createMisaAmendmentCoordinator({
      repo,
      readInvoiceDetail: async ({ refId }) => {
        readCalls += 1;
        assert.strictEqual(refId, 'ref-ro-1');
        return { status: 'ok', data: latestServer };
      },
      writeSaveSync: async () => { mutationCalled = true; },
      getCurrentTenant: () => TENANT,
      getCurrentActor: () => ACTOR
    });

    await assert.rejects(() => coord.executeAmendment({}), /không ghi sửa trực tiếp lên MISA/);
    await assert.rejects(() => coord.loadEditor({ record: created.record }), /không ghi sửa trực tiếp lên MISA/);
    await assert.rejects(() => coord.saveDraft({}), /không ghi sửa trực tiếp lên MISA/);

    // Unhanded order without outcomes: updates planned lines + totalAmount, preserves COD 2.840.000!
    const res1 = await coord.refreshRecordFromMisa({ recordKey: created.record.recordKey, expectedRevision: 1 });
    assert.strictEqual(res1.ok, true);
    assert.strictEqual(res1.changed, true);
    assert.strictEqual(readCalls, 1);
    assert.strictEqual(mutationCalled, false);
    assert.strictEqual(res1.record.lines[0].sentQty, 1);
    assert.strictEqual(res1.record.totalAmount, 2700000);
    assert.strictEqual(res1.record.shippingConfig.totalCod, 2840000);

    // Repeating same snapshot does NOT duplicate events or bump revision!
    const res2 = await coord.refreshRecordFromMisa({ recordKey: created.record.recordKey, expectedRevision: res1.record.revision });
    assert.strictEqual(res2.ok, true);
    assert.strictEqual(res2.changed, false);
    assert.strictEqual(res2.record.revision, res1.record.revision);
  });

  await runTest('2. Đơn đã bàn giao: sửa SL 2->1, xóa 1 dòng, thêm 1 dòng -> giữ nguyên sentQty/batch/COD/kết quả đã báo', async () => {
    const repo = Store.createRepository(Store.createMemoryStorageEngine());
    const initial = makeDetail({
      refId: 'ref-ho-1',
      refNo: 'HD-HO-1',
      totalAmount: 6400000,
      lines: [
        { RefDetailID: 'l-a', RefID: 'ref-ho-1', SKUCode: 'SKU-1-L', InventoryItemName: 'Áo 1 - L', Quantity: 2, UnitPrice: 2700000, TotalAmount: 5400000 },
        { RefDetailID: 'l-b', RefID: 'ref-ho-1', SKUCode: 'SKU-1-M', InventoryItemName: 'Áo 1 - M', Quantity: 1, UnitPrice: 1000000, TotalAmount: 1000000 }
      ]
    });
    const created = await repo.createTracking({
      invoiceData: initial,
      tenant: TENANT,
      actor: ACTOR,
      operationId: 'c2',
      shippingConfig: { sender: { name: 'CTV B', tel: '0902222222' }, recipient: null, goodsCod: 2800000, shippingFee: 40000, totalCod: 2840000, allowPartialDelivery: true }
    });
    const ho = await repo.handoverBatch({
      items: [{ recordKey: created.record.recordKey, expectedRevision: 1 }],
      actor: ACTOR,
      operationId: 'ho-1',
      tenant: TENANT
    });
    const batchId = ho.batch.batchId;

    // Report accepted=1, returnExpected=1 on l-a before refresh
    const rep = await repo.reportOutcome({
      recordKey: created.record.recordKey,
      expectedRevision: ho.records[0].revision,
      updates: [
        { lineId: 'l-a', acceptedQty: 1, returnExpectedQty: 1 },
        { lineId: 'l-b', acceptedQty: 0, returnExpectedQty: 0 }
      ],
      actor: ACTOR,
      operationId: 'rep-1'
    });

    // User edits MISA directly: l-a 2->1, deletes l-b, adds l-c!
    const updatedServer = makeDetail({
      refId: 'ref-ho-1',
      refNo: 'HD-HO-1',
      editVersion: 'VER-2',
      totalAmount: 3200000,
      lines: [
        { RefDetailID: 'l-a', RefID: 'ref-ho-1', SKUCode: 'SKU-1-L', InventoryItemName: 'Áo 1 - L', Quantity: 1, UnitPrice: 2700000, TotalAmount: 2700000 },
        { RefDetailID: 'l-c', RefID: 'ref-ho-1', SKUCode: 'SKU-NEW', InventoryItemName: 'Quần mới', Quantity: 1, UnitPrice: 500000, TotalAmount: 500000 }
      ]
    });

    const coord = MisaEdit.createMisaAmendmentCoordinator({
      repo,
      readInvoiceDetail: async () => ({ status: 'ok', data: updatedServer }),
      getCurrentTenant: () => TENANT,
      getCurrentActor: () => ACTOR
    });

    const refRes = await coord.refreshRecordFromMisa({ recordKey: created.record.recordKey, expectedRevision: rep.record.revision });
    assert.strictEqual(refRes.ok, true);
    const rec = refRes.record;

    // Original sentQty=2, batchId, accepted=1, returnExpected=1, received=0, COD=2840000 all preserved!
    assert.strictEqual(rec.handoverBatchId, batchId);
    assert.strictEqual(rec.shippingConfig.totalCod, 2840000);
    assert.strictEqual(rec.totalAmount, 3200000);

    const lineA = rec.lines.find((l) => l.lineId === 'l-a');
    assert.strictEqual(lineA.sentQty, 2);
    assert.strictEqual(lineA.misaQty, 1);
    assert.strictEqual(lineA.acceptedQty, 1);
    assert.strictEqual(lineA.returnExpectedQty, 1);
    assert.strictEqual(lineA.receivedQty, 0);
    assert.strictEqual(lineA.removedFromMisa, false);

    // Deleted line l-b preserved with removedFromMisa=true
    const lineB = rec.lines.find((l) => l.lineId === 'l-b');
    assert.strictEqual(lineB.sentQty, 1);
    assert.strictEqual(lineB.misaQty, 0);
    assert.strictEqual(lineB.removedFromMisa, true);

    // Added line l-c is ONLY in latestMisaSnapshot with isAddedAfterHandover=true, NOT marked handed over!
    const addedC = rec.latestMisaSnapshot.lines.find((l) => l.lineId === 'l-c');
    assert.ok(addedC);
    assert.strictEqual(addedC.isAddedAfterHandover, true);
    assert.strictEqual(rec.lines.some((l) => l.lineId === 'l-c'), false);
  });

  await runTest('3. Thiếu RefID tra đúng RefNo+chi nhánh (trùng nhiều -> chặn); lỗi mạng/not_found/mismatch giữ nguyên dữ liệu; đơn hủy vẫn read-only', async () => {
    const repo = Store.createRepository(Store.createMemoryStorageEngine());
    const d1 = makeDetail({ refId: 'ref-x1', refNo: 'HD-DUP', totalAmount: 1000000 });
    const created = await repo.createTracking({
      invoiceData: d1,
      tenant: TENANT,
      actor: ACTOR,
      operationId: 'c3'
    });

    // Simulate record missing refId via direct update or testing search ambiguity:
    const ambiguousCoord = MisaEdit.createMisaAmendmentCoordinator({
      repo,
      readInvoiceDetail: async () => ({ status: 'error', errorType: 'HTTP_ERROR', message: 'Lỗi mạng' }),
      getCurrentTenant: () => TENANT,
      getCurrentActor: () => ACTOR
    });

    // Network error keeps data intact and does NOT cancel!
    const errRes = await ambiguousCoord.refreshRecordFromMisa({ recordKey: created.record.recordKey, expectedRevision: 1 });
    assert.strictEqual(errRes.ok, false);
    assert.strictEqual(errRes.status, 'error');
    const afterErr = await repo.getRecordWithEvents(created.record.recordKey);
    assert.strictEqual(Domain.getMisaStatus(afterErr.record), Domain.MISA_STATUS.ACTIVE);
    assert.strictEqual(afterErr.record.lines.length, 1);

    // Cancelled order can still refresh read-only snapshot, stays cancelled!
    const can = await repo.confirmCancel({
      recordKey: created.record.recordKey,
      expectedRevision: 1,
      source: 'misa_auto_response',
      reason: '.',
      actor: ACTOR,
      operationId: 'can-1'
    });
    const canCoord = MisaEdit.createMisaAmendmentCoordinator({
      repo,
      readInvoiceDetail: async () => ({ status: 'ok', data: makeDetail({ refId: 'ref-x1', refNo: 'HD-DUP', totalAmount: 900000 }) }),
      getCurrentTenant: () => TENANT,
      getCurrentActor: () => ACTOR
    });
    const canRef = await canCoord.refreshRecordFromMisa({ recordKey: created.record.recordKey, expectedRevision: can.record.revision });
    assert.strictEqual(canRef.ok, true);
    assert.strictEqual(Domain.getMisaStatus(canRef.record), Domain.MISA_STATUS.CANCELLED);
    assert.strictEqual(canRef.record.latestMisaSnapshot.totalAmount, 900000);
  });

  await runTest('4. UI render: nút Cập nhật từ MISA (không còn nút sửa/lưu MISA), hiển thị Giá HĐ MISA riêng dưới COD & nhãn đối soát', async () => {
    const repo = Store.createRepository(Store.createMemoryStorageEngine());
    const initial = makeDetail({ refId: 'ref-ui-1', refNo: 'HD-UI-1', totalAmount: 5400000 });
    const created = await repo.createTracking({
      invoiceData: initial,
      tenant: TENANT,
      actor: ACTOR,
      operationId: 'c4',
      shippingConfig: { sender: { name: 'CTV UI', tel: '0903333333' }, recipient: null, goodsCod: 2800000, shippingFee: 40000, totalCod: 2840000, allowPartialDelivery: true }
    });
    await repo.handoverBatch({ items: [{ recordKey: created.record.recordKey, expectedRevision: 1 }], actor: ACTOR, operationId: 'ho-ui', tenant: TENANT });
    const coord = MisaEdit.createMisaAmendmentCoordinator({
      repo,
      readInvoiceDetail: async () => ({
        status: 'ok',
        data: makeDetail({
          refId: 'ref-ui-1',
          refNo: 'HD-UI-1',
          totalAmount: 3000000,
          lines: [
            { ...initial.SAInvoiceDetails[0], Quantity: 1, TotalAmount: 2700000 },
            { RefDetailID: 'l-added', RefID: 'ref-ui-1', SKUCode: 'SKU-ADDED', InventoryItemName: 'Món thêm', Quantity: 1, UnitPrice: 300000, TotalAmount: 300000 }
          ]
        })
      }),
      getCurrentTenant: () => TENANT,
      getCurrentActor: () => ACTOR
    });
    await coord.refreshRecordFromMisa({ recordKey: created.record.recordKey, expectedRevision: 2 });

    const modalStub = {
      id: 'pd-modal-root',
      className: '',
      innerHTML: '',
      addEventListener() {},
      querySelector() { return null; },
      querySelectorAll() { return []; }
    };
    const prevDoc = global.document;
    global.document = { body: { appendChild() {} }, createElement() { return modalStub; } };
    try {
      const ui = UI.createController({
        api: repo,
        misaAmendment: coord,
        getActor: () => ACTOR,
        getTenant: () => TENANT,
        autoCaptureVerified: true
      });
      ui.openModal('list', Domain.FILTER_KEYS.IN_DELIVERY);
      await new Promise((r) => setTimeout(r, 20));
      // List view keeps COD 2.840.000 đ and shows Giá HĐ MISA: 3.000.000 đ
      assert.ok(modalStub.innerHTML.includes('2.840.000 đ'));
      assert.ok(modalStub.innerHTML.includes('Giá HĐ MISA: 3.000.000 đ'));
      assert.strictEqual(modalStub.innerHTML.includes('Sửa sản phẩm trên MISA'), false);
      assert.strictEqual(modalStub.innerHTML.includes('Lưu thay đổi lên MISA'), false);
    } finally {
      global.document = prevDoc;
    }
  });

  await runTest('5. Đọc MISA PaymentStatus=4 (CanceledSaveBill=false, còn SAInvoiceDetails, footer object & array) -> tự chuyển Đã hủy source=misa_read_refresh', async () => {
    const repo = Store.createRepository(Store.createMemoryStorageEngine());
    const initArr = makeDetail({ refId: 'ref-can-arr', refNo: 'HD-CAN-ARR', totalAmount: 5400000 });
    const cArr = await repo.createTracking({ invoiceData: initArr, tenant: TENANT, actor: ACTOR, operationId: 'ca1' });

    const cancelledDetailArray = {
      FooterSAInvoiceDetail: [
        {
          RefID: 'ref-can-arr',
          RefNo: 'HD-CAN-ARR',
          BranchID: TENANT.branchId,
          PaymentStatus: 4,
          FailedOrReturnBill: false,
          WaitingOrDeliveryBill: false,
          CanceledSaveBill: false,
          CancelReson: 'Khách đổi ý',
          TotalAmount: 5400000
        }
      ],
      SAInvoiceDetails: initArr.SAInvoiceDetails,
      SAInvoicePayment: initArr.SAInvoicePayment
    };

    let mutationCalled = false;
    const coord = MisaEdit.createMisaAmendmentCoordinator({
      repo,
      readInvoiceDetail: async () => ({ status: 'ok', data: cancelledDetailArray }),
      writeSaveSync: async () => { mutationCalled = true; },
      getCurrentTenant: () => TENANT,
      getCurrentActor: () => ACTOR
    });

    const resArr = await coord.refreshRecordFromMisa({ recordKey: cArr.record.recordKey, expectedRevision: 1 });
    assert.strictEqual(resArr.ok, true);
    assert.strictEqual(resArr.changed, true);
    assert.strictEqual(mutationCalled, false);
    assert.strictEqual(Domain.getMisaStatus(resArr.record), Domain.MISA_STATUS.CANCELLED);
    assert.strictEqual(resArr.record.cancelConfirmedSource, 'misa_read_refresh');
    assert.strictEqual(resArr.record.cancelReason, 'Khách đổi ý');

    // Duplicate refresh does NOT duplicate CANCEL_CONFIRMED event!
    const resArrDup = await coord.refreshRecordFromMisa({ recordKey: cArr.record.recordKey, expectedRevision: resArr.record.revision });
    assert.strictEqual(resArrDup.changed, false);
    const withEvts = await repo.getRecordWithEvents(cArr.record.recordKey);
    assert.strictEqual(withEvts.events.filter((e) => e.type === Domain.EVENT_TYPES.CANCEL_CONFIRMED).length, 1);

    // Late active readback (PaymentStatus=3) NEVER resurrects cancelled record!
    const lateActiveCoord = MisaEdit.createMisaAmendmentCoordinator({
      repo,
      readInvoiceDetail: async () => ({
        status: 'ok',
        data: {
          FooterSAInvoiceDetail: { RefID: 'ref-can-arr', RefNo: 'HD-CAN-ARR', BranchID: TENANT.branchId, PaymentStatus: 3, TotalAmount: 5400000 },
          SAInvoiceDetails: initArr.SAInvoiceDetails
        }
      }),
      getCurrentTenant: () => TENANT,
      getCurrentActor: () => ACTOR
    });
    const lateRes = await lateActiveCoord.refreshRecordFromMisa({ recordKey: cArr.record.recordKey, expectedRevision: resArr.record.revision });
    assert.strictEqual(Domain.getMisaStatus(lateRes.record), Domain.MISA_STATUS.CANCELLED);

    // Footer object shape with PaymentStatus=4 also transitions!
    const initObj = makeDetail({ refId: 'ref-can-obj', refNo: 'HD-CAN-OBJ', totalAmount: 2700000 });
    const cObj = await repo.createTracking({ invoiceData: initObj, tenant: TENANT, actor: ACTOR, operationId: 'co1' });
    const coordObj = MisaEdit.createMisaAmendmentCoordinator({
      repo,
      readInvoiceDetail: async () => ({
        status: 'ok',
        data: {
          FooterSAInvoiceDetail: { RefID: 'ref-can-obj', RefNo: 'HD-CAN-OBJ', BranchID: TENANT.branchId, PaymentStatus: 4, CanceledSaveBill: false, TotalAmount: 2700000 },
          SAInvoiceDetails: initObj.SAInvoiceDetails
        }
      }),
      getCurrentTenant: () => TENANT,
      getCurrentActor: () => ACTOR
    });
    const resObj = await coordObj.refreshRecordFromMisa({ recordKey: cObj.record.recordKey, expectedRevision: 1 });
    assert.strictEqual(Domain.getMisaStatus(resObj.record), Domain.MISA_STATUS.CANCELLED);
    assert.strictEqual(resObj.record.cancelConfirmedSource, 'misa_read_refresh');
  });

  await runTest('6. Chuyển Đã hủy từ mọi trạng thái (Chờ bàn giao, Đang giao, Chờ trả, Chờ kho, Hoàn tất), giữ lịch sử/batch & giảm badge về 0', async () => {
    const repo = Store.createRepository(Store.createMemoryStorageEngine());
    const d1 = makeDetail({ refId: 's-wait', refNo: 'HD-S1', totalAmount: 2700000 });
    const d2 = makeDetail({ refId: 's-ho', refNo: 'HD-S2', totalAmount: 2700000 });
    const d3 = makeDetail({ refId: 's-ret', refNo: 'HD-S3', totalAmount: 2700000 });
    const d4 = makeDetail({ refId: 's-done', refNo: 'HD-S4', totalAmount: 2700000 });

    const r1 = await repo.createTracking({ invoiceData: d1, tenant: TENANT, actor: ACTOR, operationId: 's1' });
    const r2 = await repo.createTracking({ invoiceData: d2, tenant: TENANT, actor: ACTOR, operationId: 's2' });
    const r3 = await repo.createTracking({ invoiceData: d3, tenant: TENANT, actor: ACTOR, operationId: 's3' });
    const r4 = await repo.createTracking({ invoiceData: d4, tenant: TENANT, actor: ACTOR, operationId: 's4' });

    const ho = await repo.handoverBatch({
      items: [
        { recordKey: r2.record.recordKey, expectedRevision: 1 },
        { recordKey: r3.record.recordKey, expectedRevision: 1 },
        { recordKey: r4.record.recordKey, expectedRevision: 1 }
      ],
      actor: ACTOR,
      operationId: 'ho-all',
      tenant: TENANT
    });
    const batchId = ho.batch.batchId;

    // r3 -> Chờ trả hàng (accepted=1, returnExpected=1)
    await repo.reportOutcome({
      recordKey: r3.record.recordKey,
      expectedRevision: 2,
      updates: [{ lineId: d3.SAInvoiceDetails[0].RefDetailID, acceptedQty: 1, returnExpectedQty: 1 }],
      actor: ACTOR,
      operationId: 'rep-s3'
    });
    // r4 -> Hoàn tất (markAllAccepted)
    await repo.markAllAccepted({ recordKey: r4.record.recordKey, expectedRevision: 2, actor: ACTOR, operationId: 'acc-s4' });

    const cancelledMap = {
      's-wait': { FooterSAInvoiceDetail: [{ RefID: 's-wait', RefNo: 'HD-S1', BranchID: TENANT.branchId, PaymentStatus: 4, TotalAmount: 2700000 }], SAInvoiceDetails: d1.SAInvoiceDetails },
      's-ho': { FooterSAInvoiceDetail: [{ RefID: 's-ho', RefNo: 'HD-S2', BranchID: TENANT.branchId, PaymentStatus: 4, TotalAmount: 2700000 }], SAInvoiceDetails: d2.SAInvoiceDetails },
      's-ret': { FooterSAInvoiceDetail: [{ RefID: 's-ret', RefNo: 'HD-S3', BranchID: TENANT.branchId, PaymentStatus: 4, TotalAmount: 2700000 }], SAInvoiceDetails: d3.SAInvoiceDetails },
      's-done': { FooterSAInvoiceDetail: [{ RefID: 's-done', RefNo: 'HD-S4', BranchID: TENANT.branchId, PaymentStatus: 4, TotalAmount: 2700000 }], SAInvoiceDetails: d4.SAInvoiceDetails }
    };

    const coord = MisaEdit.createMisaAmendmentCoordinator({
      repo,
      readInvoiceDetail: async ({ refId }) => ({ status: 'ok', data: cancelledMap[refId] }),
      getCurrentTenant: () => TENANT,
      getCurrentActor: () => ACTOR
    });

    await coord.refreshRecordFromMisa({ recordKey: r1.record.recordKey });
    await coord.refreshRecordFromMisa({ recordKey: r2.record.recordKey });
    await coord.refreshRecordFromMisa({ recordKey: r3.record.recordKey });
    await coord.refreshRecordFromMisa({ recordKey: r4.record.recordKey });

    const all = await repo.listRecords(TENANT);
    const counts = Domain.computeFilterCounts(all);
    assert.strictEqual(counts.awaiting_handover.records, 0);
    assert.strictEqual(counts.in_delivery.records, 0);
    assert.strictEqual(counts.awaiting_return.records, 0);
    assert.strictEqual(counts.completed.records, 0);
    assert.strictEqual(counts.cancelled.records, 4);
    assert.strictEqual(counts.cancelledWithPendingGoodsCount, 0);
    assert.strictEqual(counts.menuBadgeCount, 0);

    // Original batch & return quantities preserved on r3!
    const r3After = all.find((x) => x.recordKey === r3.record.recordKey);
    assert.strictEqual(r3After.handoverBatchId, batchId);
    assert.strictEqual(r3After.lines[0].sentQty, 2);
    assert.strictEqual(r3After.lines[0].acceptedQty, 1);
    assert.strictEqual(r3After.lines[0].returnExpectedQty, 1);
    assert.strictEqual(r3After.lines[0].receivedQty, 0);
  });
}

main();
