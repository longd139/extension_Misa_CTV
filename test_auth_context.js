const assert = require('assert');
const fs = require('fs');
const vm = require('vm');
const Auth = require('./content/auth-context.js');
function storage(values = {}) {
  return { values, get length() { return Object.keys(values).length; },
    key(i) { return Object.keys(values)[i]; }, getItem(k) { return values[k] ?? null; } };
}
const location = { hostname: 'cobedenim.mshopkeeper.vn', origin: 'https://cobedenim.mshopkeeper.vn', pathname: '/salecloudg1/' };
const shop = storage({ cobedenim_access_token: 'shop-token', cobedenim_CurrentBranchID: 'shop-branch',
  cobedenim_userId: 'shop-account', cobedenim_userName: 'CASHIER-SHOP', other_Token: 'other-token' });
const resolver = Auth.createResolver({ location, storages: [null, shop] });
assert.strictEqual(resolver.resolve().userId, 'shop-account');
assert.strictEqual(resolver.resolve().userName, 'CASHIER-SHOP');
assert.strictEqual(resolver.resolve().backend, 'backendg1');
assert.strictEqual(resolver.resolve().ready, true);
console.log('PASS: current shop account, company scoped, not first token key');

const session = storage({ cobedenim_Token: 'session-token', cobedenim_UserInfo: JSON.stringify({
  UserID: 'session-account', UserName: 'SESSION-CASHIER', CurrentBranchID: 'session-branch' }) });
const s = Auth.createResolver({ location, storages: [session, shop] });
assert.strictEqual(s.resolve().token, 'session-token');
assert.strictEqual(s.resolve().userId, 'session-account');
assert.strictEqual(s.resolve().branchId, 'session-branch');
console.log('PASS: session-only Token and structured/case-insensitive user info');

const missing = Auth.createResolver({ location, storages: [storage({ cobedenim_Token: 'new-session' }), shop] });
assert.strictEqual(missing.resolve().ready, false);
assert.strictEqual(missing.resolve().userId, '');
assert.strictEqual(Auth.createResolver({ location, storages: [storage()] }).resolve().branchId, '');
assert.strictEqual(resolver.observe({ companyCode: 'other', userId: 'wrong' }), false);
console.log('PASS: incomplete login never borrows another account/branch');

assert.strictEqual(resolver.observe({ companyCode: 'cobedenim', branchId: 'new-branch', userId: 'actual-user', userName: 'ACTUAL' }), true);
assert.strictEqual(resolver.resolve().branchId, 'new-branch');
shop.values.cobedenim_access_token = 'new-login';
shop.values.cobedenim_userId = 'new-login-user';
shop.values.cobedenim_userName = 'NEW';
assert.strictEqual(resolver.resolve().userId, 'new-login-user');
delete shop.values.cobedenim_access_token;
assert.strictEqual(resolver.resolve().ready, false);
assert.strictEqual(resolver.resolve().userId, 'new-login-user');
console.log('PASS: observed branch, login switch and logout invalidate observed metadata');

(async () => {
  const messages = [];
  class XHR {
    open() {} setRequestHeader() {} send() { this.sent = true; } addEventListener() {}
  }
  const response = { status: 200, ok: true };
  let sentArgs;
  const w = { location, addEventListener() {}, postMessage(msg) { messages.push(msg); },
    fetch: async (...args) => { sentArgs = args; return response; } };
  vm.runInNewContext(fs.readFileSync('./content/injected.js', 'utf8'), {
    window: w, XMLHttpRequest: XHR, URL, Request, URLSearchParams, console: { log() {}, warn() {} }
  });
  const headers = new Headers({ companycode: 'cobedenim', 'x-misa-branchid': 'shop-B',
    'x-misa-userid': 'cashier-B', 'x-misa-username': 'CASHIER-B', authorization: 'Bearer SECRET' });
  const url = location.origin + '/salecloud/backendg1/api/v1/read-example';
  assert.strictEqual(await w.fetch(new Request(url, { headers })), response);
  assert.strictEqual(sentArgs[0].headers.get('authorization'), 'Bearer SECRET');
  const metadata = messages.find(m => m.type === '__CTV_SESSION_CONTEXT__');
  assert.strictEqual(metadata.payload.userId, 'cashier-B');
  assert.ok(!JSON.stringify(messages).includes('SECRET'));
  const x = new XHR(); x.open('GET', url);
  x.setRequestHeader('companycode', 'cobedenim'); x.setRequestHeader('x-misa-branchid', 'branch-C');
  x.setRequestHeader('x-misa-userid', 'user-C'); x.setRequestHeader('authorization', 'Bearer XHRSECRET');
  x.send(); assert.strictEqual(x.sent, true);
  assert.strictEqual(messages.at(-1).payload.userId, 'user-C');
  assert.ok(!JSON.stringify(messages).includes('XHRSECRET'));
  const count = messages.length;
  await w.fetch('https://example.com/salecloud/backendg1/api/v1/read-example', { headers });
  assert.strictEqual(messages.length, count);
  const live = Auth.createResolver({ location, storages: [storage({ cobedenim_Token: 'current' })] });
  live.observe(metadata.payload);
  assert.strictEqual(live.resolve().userId, 'cashier-B');
  assert.strictEqual(live.resolve().ready, true);
  console.log('PASS: real interceptor fetch/Request/Headers and XHR metadata, no token bridge or foreign host');
})().catch(err => { console.error(err); process.exitCode = 1; });
