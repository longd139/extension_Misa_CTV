const assert = require('assert');
const Context = require('./content/pos-customer-context.js');
const Adapter = require('./partial-delivery/misa-adapter.js');
const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
function docFor(component, name = 'CTV Shop') {
  const field = { __vue__: component, parentElement: null,
    querySelector: () => name ? { textContent: name } : null };
  return { querySelector: () => field };
}
assert.strictEqual(Context.readSelectedCustomer(docFor({ $props: { value: {
  CustomerID: A, CustomerName: 'CTV Shop' } } })).customerId, A);
assert.strictEqual(Context.readSelectedCustomer(docFor({ $props: { value: A } })).customerId, A);
assert.strictEqual(Context.readSelectedCustomer(docFor({ props: { modelValue: {
  CustomerID: B, CustomerName: 'CTV Shop' } } })).customerId, B);
assert.strictEqual(Context.readSelectedCustomer(docFor({ $data: { selectedCustomer: {
  CustomerID: B, CustomerName: 'CTV Shop' } } })).customerId, B);
console.log('PASS: Vue2/Vue3 selected model and exact scalar ID, no observed network needed');
assert.strictEqual(Context.readSelectedCustomer(docFor({ $props: { value: {
  CustomerID: A, CustomerName: 'Other' } } })).found, false);
assert.strictEqual(Context.readSelectedCustomer(docFor({ $props: { value: {
  CustomerID: A, CustomerName: 'CTV Shop' } }, $data: { selectedCustomer: {
    CustomerID: B, CustomerName: 'CTV Shop' } } })).reason, 'AMBIGUOUS_CUSTOMER_MODEL');
assert.strictEqual(Context.readSelectedCustomer(docFor({ $data: { options: [{ CustomerID: A, CustomerName: 'CTV Shop' }] } })).found, false);
assert.strictEqual(Context.readSelectedCustomer(docFor({}, '')).reason, 'NO_CUSTOMER_SELECTED');
console.log('PASS: no picking customers from options, mismatched name or ambiguous state');

(async () => {
  const tenant = { companyCode: 'cobedenim', branchId: 'shop-branch' };
  let fetchCount = 0;
  const resolver = Adapter.createPosCustomerResolver({
    getCurrentTenant: () => tenant, getCurrentCreds: () => ({ token: 'fake' }),
    readSelectedCustomer: async () => ({ found: true, customerId: B, name: 'CTV Shop' }),
    fetchCustomerById: async ({ customerId }) => { fetchCount++;
      return { customerId, name: '', tel: '0900000000', address: 'Shop address' }; }
  });
  const result = await resolver.resolveSelectedCustomer({ selectedDomName: 'CTV Shop', draftKey: 'shop-draft' });
  assert.strictEqual(result.customerId, B);
  assert.strictEqual(result.name, 'CTV Shop'); // API may omit CustomerName; identity still comes from selected model.
  assert.strictEqual(result.partialIdentity, false);
  assert.strictEqual(fetchCount, 1);
  console.log('PASS: reload/cached POS selection → exact-ID profile read, response without name supported');

  let reads = 0;
  const race = Adapter.createPosCustomerResolver({
    getCurrentTenant: () => tenant, getCurrentCreds: () => ({}),
    readSelectedCustomer: async () => ({ found: true, customerId: ++reads === 1 ? A : B, name: 'CTV Shop' }),
    fetchCustomerById: async ({ customerId }) => ({ customerId, name: 'CTV Shop', tel: '', address: '' })
  });
  assert.strictEqual((await race.resolveSelectedCustomer({ selectedDomName: 'CTV Shop', draftKey: 'd' })).found, false);
  console.log('PASS: same-name customer switched during API read cannot fill the old customer');

  const listeners = [], replies = [];
  const w = { location: { origin: 'https://cobedenim.mshopkeeper.vn' },
    document: docFor({ $props: { value: { CustomerID: A, CustomerName: 'CTV Shop' } } }),
    addEventListener: (_, fn) => listeners.push(fn), postMessage: msg => replies.push(msg) };
  Context.install(w); Context.install(w);
  assert.strictEqual(listeners.length, 1);
  listeners[0]({ source: w, origin: w.location.origin, data: { type: '__CTV_READ_SELECTED_CUSTOMER__', requestId: 'req1' } });
  assert.strictEqual(replies[0].requestId, 'req1');
  assert.strictEqual(replies[0].customer.customerId, A);
  assert.strictEqual(replies[0].customer.token, undefined);
  listeners[0]({ source: w, origin: 'https://other.example', data: { type: '__CTV_READ_SELECTED_CUSTOMER__', requestId: 'bad' } });
  assert.strictEqual(replies.length, 1);
  console.log('PASS: correlated read-only bridge, duplicate install and foreign-origin rejection');
})().catch(err => { console.error(err); process.exitCode = 1; });
