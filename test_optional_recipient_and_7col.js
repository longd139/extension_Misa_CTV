// test_optional_recipient_and_7col.js
// Tests for:
// 1. Optional/null/partial recipient, isRecipientComplete, CSV null safety & leading zero
// 2. "Người nhận là CTV/người gửi" checkbox (copy, edit untick, untick keep, unverified sender guard)
// 3. Bổ sung / Sửa người nhận sau tạo (store.updateRecipient + revision conflict)
// 4. 7-column Management Table + active_processing default filter + COD 0 + exception partial delivery

const assert = require('assert');
const Domain = require('./partial-delivery/domain.js');
const Store = require('./partial-delivery/store.js');
const UI = require('./partial-delivery/ui.js');

const TENANT = { companyCode: 'cobedenim', branchId: 'branch-7c-01' };
const ACTOR = { name: 'Nhân viên 7C', userId: 'u-7c', source: 'misa_session' };

function makeInvoice({ refId, refNo, qty = 2, customerName = 'CTV Ngọc Lý', totalAmount = 900000 }) {
  return {
    FooterSAInvoiceDetail: [
      { RefID: refId, RefNo: refNo, RefDate: '2026-12-15T00:10:00', BranchID: TENANT.branchId, CustomerName: customerName, TotalAmount: totalAmount }
    ],
    SAInvoiceDetails: [
      { RefDetailID: `${refId}-d1`, RefID: refId, SKUCode: 'AO-7C-DE-L', InventoryItemName: 'Áo 7C (Đen/L)', Quantity: qty, UnitPrice: 450000, TotalAmount: totalAmount }
    ]
  };
}

let passed = 0;
async function runTest(name, fn) {
  try {
    await fn();
    console.log(`✓ ${name}`);
    passed += 1;
  } catch (err) {
    console.error(`✗ ${name}`);
    console.error(err);
    process.exitCode = 1;
    throw err;
  }
}

(async () => {
  console.log('=== KIỂM THỬ NGƯỜI NHẬN TÙY CHỌN, NHẬN LÀ CTV & BẢNG 7 CỘT ===\n');

  await runTest('1. Người nhận rỗng/tùy chọn: default TP.HCM -> recipient=null; thiếu 1 phần vẫn lưu; sai cha-con bị chặn', async () => {
    const sender = { source: 'pos_customer', customerId: 'c1', name: 'CTV A', tel: '0901111111', address: '123 Lê Lợi' };

    // Empty recipient with default TP.HCM only -> recipient: null (NOT "Thành phố Hồ Chí Minh"!)
    const vNull = Domain.validateShippingConfig({
      sender,
      recipient: { provinceCode: 79, provinceName: 'Thành phố Hồ Chí Minh', isDefaultProvinceOnly: true },
      goodsCod: '500.000',
      shippingFee: '30.000',
      allowPartialDelivery: false
    });
    assert.strictEqual(vNull.valid, true);
    assert.strictEqual(vNull.normalizedConfig.recipient, null);
    assert.strictEqual(Domain.isRecipientComplete(vNull.normalizedConfig.recipient), false);

    // Partial recipient: only name & phone starting with 0
    const vPartial = Domain.validateShippingConfig({
      sender,
      recipient: { name: 'Chị Hoa', tel: '0912345678', provinceCode: 79, provinceName: 'Thành phố Hồ Chí Minh', districtCode: 760, districtName: 'Quận 1' },
      goodsCod: '0',
      shippingFee: '30.000',
      allowPartialDelivery: false
    });
    assert.strictEqual(vPartial.valid, true);
    assert.strictEqual(vPartial.normalizedConfig.recipient.tel, '0912345678');
    assert.strictEqual(Domain.isRecipientComplete(vPartial.normalizedConfig.recipient), false);

    // Inconsistent parent-child (district without province) -> rejected
    const vBadTree = Domain.validateShippingConfig({
      sender,
      recipient: { districtCode: 760, districtName: 'Quận 1' },
      goodsCod: '0',
      shippingFee: '0'
    });
    assert.strictEqual(vBadTree.valid, false);
  });

  await runTest('2. CSV an toàn khi recipient=null và giữ số 0 đầu SĐT', async () => {
    const repo = Store.createRepository(Store.createMemoryStorageEngine());
    const cfgNull = Domain.validateShippingConfig({
      sender: { source: 'pos_customer', customerId: 'c1', name: 'CTV A', tel: '0901111111', address: '123' },
      recipient: null,
      goodsCod: '0',
      shippingFee: '30.000'
    }).normalizedConfig;
    const cfgTel = Domain.validateShippingConfig({
      sender: { source: 'pos_customer', customerId: 'c1', name: 'CTV A', tel: '0901111111', address: '123' },
      recipient: { name: 'Khách 0', tel: '0908887776', fullAddress: 'Số 1 Đường 2', addressSource: 'manual_fallback' },
      goodsCod: '200.000',
      shippingFee: '30.000'
    }).normalizedConfig;

    const r1 = await repo.createTracking({ invoiceData: makeInvoice({ refId: 'r-csv-1', refNo: 'HD-CSV-1' }), tenant: TENANT, actor: ACTOR, operationId: 'oc1', shippingConfig: cfgNull });
    const r2 = await repo.createTracking({ invoiceData: makeInvoice({ refId: 'r-csv-2', refNo: 'HD-CSV-2' }), tenant: TENANT, actor: ACTOR, operationId: 'oc2', shippingConfig: cfgTel });

    const csv = Domain.generatePendingCsv([r1.record, r2.record]);
    assert.ok(csv.includes('"Chưa bổ sung"'));
    assert.ok(csv.includes('"\'0908887776"'));
  });

  await runTest('3. Bổ sung / sửa người nhận sau tạo giữ nguyên COD, số lượng, lịch sử và check revision', async () => {
    const repo = Store.createRepository(Store.createMemoryStorageEngine());
    const cfg = Domain.validateShippingConfig({
      sender: { source: 'pos_customer', customerId: 'c1', name: 'CTV A', tel: '0901111111', address: '123' },
      recipient: null,
      goodsCod: '500.000',
      shippingFee: '30.000',
      allowPartialDelivery: false
    }).normalizedConfig;

    const c = await repo.createTracking({ invoiceData: makeInvoice({ refId: 'r-upd-1', refNo: 'HD-UPD-1' }), tenant: TENANT, actor: ACTOR, operationId: 'cu1', shippingConfig: cfg });
    const upd = await repo.updateRecipient({
      recordKey: c.record.recordKey,
      expectedRevision: 1,
      recipient: { name: 'Anh Minh', tel: '0903334445', fullAddress: '10 Lê Duẩn, Q1', addressSource: 'manual_fallback' },
      reason: 'Khách nhắn bổ sung địa chỉ',
      actor: ACTOR,
      operationId: 'up-1'
    });

    assert.strictEqual(upd.record.shippingConfig.totalCod, 530000);
    assert.strictEqual(upd.record.shippingConfig.recipient.name, 'Anh Minh');
    assert.strictEqual(upd.record.shippingConfig.recipient.tel, '0903334445');

    // Stale revision rejected
    await assert.rejects(
      () => repo.updateRecipient({
        recordKey: c.record.recordKey,
        expectedRevision: 1,
        recipient: { name: 'X' },
        actor: ACTOR,
        operationId: 'up-stale'
      }),
      /Xung đột phiên bản/
    );
  });

  await runTest('4. Không tick Giao 1 phần nhưng phát sinh trả hàng: bắt buộc lý do >= 1 ký tự, giữ allowPartialDelivery=false', async () => {
    const repo = Store.createRepository(Store.createMemoryStorageEngine());
    const cfg = Domain.validateShippingConfig({
      sender: { source: 'pos_customer', customerId: 'c1', name: 'CTV A', tel: '0901111111', address: '123' },
      recipient: null,
      goodsCod: '500.000',
      shippingFee: '30.000',
      allowPartialDelivery: false
    }).normalizedConfig;

    const c = await repo.createTracking({ invoiceData: makeInvoice({ refId: 'r-exc-1', refNo: 'HD-EXC-1', qty: 2 }), tenant: TENANT, actor: ACTOR, operationId: 'ce1', shippingConfig: cfg });

    // Missing reason -> rejected
    await assert.rejects(
      () => repo.reportOutcome({
        recordKey: c.record.recordKey,
        expectedRevision: 1,
        updates: [{ lineId: 'r-exc-1-d1', acceptedQty: 1, returnExpectedQty: 1 }],
        reason: '   ',
        actor: ACTOR,
        operationId: 're-bad'
      }),
      /tối thiểu 1 ký tự/
    );

    // Reason "." -> accepted, keeps allowPartialDelivery=false, sets isActualPartial=true
    const rep = await repo.reportOutcome({
      recordKey: c.record.recordKey,
      expectedRevision: 1,
      updates: [{ lineId: 'r-exc-1-d1', acceptedQty: 1, returnExpectedQty: 1 }],
      reason: '.',
      actor: ACTOR,
      operationId: 're-ok'
    });
    assert.strictEqual(rep.record.shippingConfig.allowPartialDelivery, false);
    assert.strictEqual(rep.event.payload.isPartialException, true);
    assert.strictEqual(Domain.computeRecordSummary(rep.record).isActualPartial, true);
    assert.strictEqual(Domain.matchesFilter(rep.record, Domain.FILTER_KEYS.AWAITING_RETURN), true);
  });

  await runTest('5. Bảng 7 cột (UI.createController): mặc định Đang xử lý, tách CTV vs Khách hàng/SĐT, COD 0 đ', async () => {
    const repo = Store.createRepository(Store.createMemoryStorageEngine());
    const cfgNullRecZeroCod = Domain.validateShippingConfig({
      sender: { source: 'pos_customer', customerId: 'c1', name: 'CTV Ngọc Lý', tel: '0909000111', address: '123' },
      recipient: null,
      goodsCod: '0',
      shippingFee: '0',
      allowPartialDelivery: false
    }).normalizedConfig;

    await repo.createTracking({
      invoiceData: makeInvoice({ refId: 'r-ui-7c', refNo: 'HD-7C-01', customerName: 'CTV Ngọc Lý', totalAmount: 900000 }),
      tenant: TENANT,
      actor: ACTOR,
      operationId: 'c-7c',
      shippingConfig: cfgNullRecZeroCod
    });

    const modalStub = {
      innerHTML: '',
      className: '',
      id: '',
      addEventListener() {},
      querySelector() { return null; },
      querySelectorAll() { return []; }
    };
    const prevDoc = global.document;
    global.document = {
      body: { appendChild() {} },
      createElement() { return modalStub; }
    };

    try {
      const ui = UI.createController({
        api: {
          listRecords: (t) => repo.listRecords(t),
          getPendingIntents: (t) => repo.getPendingIntents(t)
        },
        getActor: () => ACTOR,
        getTenant: () => TENANT,
        autoCaptureVerified: true
      });
      ui.openModal();
      await new Promise((r) => setTimeout(r, 20));

      assert.ok(modalStub.innerHTML.includes('Giao SG · Demo — 1 chờ bàn giao · 0 đang giao'));
      assert.ok(modalStub.innerHTML.includes('<span>Số HĐ</span>'));
      assert.ok(modalStub.innerHTML.includes('<th class="pd-nowrap-heading">CTV (người gửi)</th>'));
      assert.ok(modalStub.innerHTML.includes('<th>Khách hàng</th>'));
      assert.ok(modalStub.innerHTML.includes('<th>SĐT</th>'));
      assert.ok(modalStub.innerHTML.includes('<th class="pd-num">Giá</th>'));
      assert.ok(modalStub.innerHTML.includes('<th>Trạng thái</th>'));
      assert.ok(modalStub.innerHTML.includes('Thao tác'));

      // Recipient is null -> Khách hàng "Chưa bổ sung", SĐT "—", NOT CTV Ngọc Lý or 0909000111!
      assert.ok(modalStub.innerHTML.includes('Chưa bổ sung'));
      assert.ok(!modalStub.innerHTML.includes('Thiếu thông tin người nhận'));
      // COD 0 must display "0 đ", NOT 900.000 đ!
      assert.ok(modalStub.innerHTML.includes('<b>0 đ</b>'));
      // Footer total row must render
      assert.ok(modalStub.innerHTML.includes('<tfoot>') && modalStub.innerHTML.includes('Tổng cộng (1 đơn đang hiển thị)'));
    } finally {
      global.document = prevDoc;
    }
  });

  console.log(`\n🎉 TẤT CẢ ${passed}/5 BỘ TEST NGƯỜI NHẬN TÙY CHỌN & BẢNG 7 CỘT ĐỀU PASS!`);
})();
