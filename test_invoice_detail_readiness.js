const assert = require('assert');
const Domain = require('./partial-delivery/domain.js');
const Adapter = require('./partial-delivery/misa-adapter.js');
const Store = require('./partial-delivery/store.js');
const tenant = { companyCode: 'cobedenim', branchId: 'shop-branch' };
const refId = 'invoice-new';
const detail = { FooterSAInvoiceDetail: [{ RefID: refId, RefNo: 'HD-NEW', BranchID: tenant.branchId }],
  SAInvoiceDetails: [{ RefDetailID: 'line-1', SKUCode: 'SHIRT-M', Quantity: 1 }] };
const creds = { ...tenant, token: 'test-token', backend: 'backendg1' };
function controller(repo, reader, tm) {
  return Adapter.createAutoCaptureController({ toggleManager: tm,
    savePendingIntent: i => repo.savePendingIntent(i), deletePendingIntent: id => repo.deletePendingIntent(id),
    fetchInvoiceDetail: reader, createTrackingRecord: p => repo.createTracking(p),
    getCurrentTenant: () => tenant, getCurrentActor: () => ({ name: 'Shop' }),
    getActiveDraftKey: () => 'draft', retryDelaysMs: [0, 0] });
}
async function capture(ctrl, requestId) {
  ctrl.handleSaveSyncRequest({ requestId, ...tenant, invoices: [{ refId, branchId: tenant.branchId }], isBatch: false });
  return ctrl.handleSaveSyncResponse({ requestId, httpOk: true, Success: true, Code: 200, Data: { RefNo: 'HD-NEW' } });
}
(async () => {
  for (const shape of [detail, [detail], JSON.stringify(detail), { Success: true, Data: detail }]) {
    assert.strictEqual(Domain.normalizeMisaInvoiceData(shape).refId, refId);
    assert.strictEqual(Adapter.validateInvoiceDetail(shape, { refId }).FooterSAInvoiceDetail[0].RefID, refId);
  }
  for (const invalid of [{}, [], [{ RefNo: 'HD-NEW' }], [detail, detail]]) {
    assert.throws(() => Adapter.validateInvoiceDetail(invalid, { refId }), { code: 'INVOICE_DETAIL_NOT_READY' });
  }
  assert.throws(() => Adapter.validateInvoiceDetail(detail, { refId: 'wrong' }), { code: 'INVOICE_IDENTITY_MISMATCH' });
  assert.throws(() => Adapter.validateInvoiceDetail(detail, { refId, refNo: 'wrong' }), { code: 'INVOICE_IDENTITY_MISMATCH' });
  console.log('PASS: wrappers normalized; empty/partial/ambiguous data never given an invented RefID');

  const calls = [];
  const values = [null, {}, detail];
  const result = await Adapter.fetchInvoiceDetailFromMisa({ refId, creds, retryDelaysMs: [0, 0],
    fetchFn: async (url, options) => { calls.push({ url, options }); return { ok: true, json: async () => ({ Success: true, Data: values.shift() }) }; } });
  assert.strictEqual(Domain.normalizeMisaInvoiceData(result).refId, refId);
  assert.strictEqual(calls.length, 3);
  assert.ok(calls.every(c => c.options.method === 'GET' && c.options.cache === 'no-store'));
  console.log('PASS: read adapter retries null/empty successful responses, using GET only');

  let count = 0;
  const repo = Store.createRepository(Store.createMemoryStorageEngine());
  const tm = Adapter.createDraftToggleManager(); tm.setEnabled('draft', true);
  const ctrl = controller(repo, async () => (++count < 3 ? { FooterSAInvoiceDetail: [] } : detail), tm);
  const captured = await capture(ctrl, 'request-1');
  assert.strictEqual(captured.outcome, 'SAVED');
  assert.strictEqual(count, 3);
  assert.strictEqual((await repo.listRecords(tenant)).length, 1);
  console.log('PASS: auto-capture retries validation failure rather than prematurely saving partial data');

  const repo2 = Store.createRepository(Store.createMemoryStorageEngine());
  const tm2 = Adapter.createDraftToggleManager();
  tm2.setShippingConfig('draft', { sender: null, recipient: { name: 'Receiver' }, goodsCod: 60000, shippingFee: 0, allowPartialDelivery: false });
  const failed = await capture(controller(repo2, async () => ({}), tm2), 'request-2');
  assert.strictEqual(failed.outcome, 'MISA_SUCCEEDED_AWAITING_DETAIL');
  const pending = (await repo2.getPendingIntents(tenant))[0];
  assert.strictEqual(pending.refId, refId); assert.strictEqual(pending.refNo, 'HD-NEW');
  assert.strictEqual(pending.shippingConfig.totalCod, 60000);
  assert.strictEqual(pending.shippingConfig.recipient.name, 'Receiver');
  assert.strictEqual((await repo2.listRecords(tenant)).length, 0);
  const fresh = await Adapter.fetchInvoiceDetailFromMisa({ refId: pending.refId, creds,
    fetchFn: async () => ({ ok: true, json: async () => ({ Success: true, Data: [detail] }) }) });
  const recovered = await repo2.createTracking({ invoiceData: fresh, tenant, actor: { name: 'Shop' },
    operationId: 'recover', shippingConfig: pending.shippingConfig });
  assert.strictEqual(recovered.record.shippingConfig.totalCod, 60000);
  assert.strictEqual(recovered.record.refId, refId);
  const safe = await Adapter.readInvoiceDetailSafe({ refId, creds,
    fetchFn: async () => ({ ok: true, status: 200, json: async () => ({ Success: true, Data: {} }) }) });
  assert.strictEqual(safe.status, 'error'); assert.strictEqual(safe.errorType, 'INVOICE_DETAIL_NOT_READY');
  console.log('PASS: pending keeps identity/COD/receiver and recovers later; partial safe read is an error');
})().catch(error => { console.error(error); process.exitCode = 1; });
