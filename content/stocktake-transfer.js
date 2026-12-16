(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./stocktake-domain.js'));
  else root.CTVStocktakeTransfer = factory(root.CTVStocktake);
})(typeof self !== 'undefined' ? self : globalThis, function (Domain) {
  'use strict';
  const KEY = 'ctvStocktakeTransfer';
  async function handle(message, sender, api) {
    if (sender.id !== api.runtime.id || !Number.isInteger(sender.tab?.id) || sender.frameId !== 0) throw new Error('Nguồn yêu cầu không hợp lệ.');
    const url = new URL(sender.url);
    const reports = ['https://tra-cuu-misa.pages.dev', 'http://localhost:3000', 'http://127.0.0.1:3000'].includes(url.origin) &&
      /^\/admin-reports(?:\.html)?\/?$/.test(url.pathname);
    if (message.action === 'CTV_STOCKTAKE_TRANSFER_SET' && reports) {
      const bundle = Domain.validateBundle(message.bundle);
      await api.storage.session.set({ [KEY]: bundle });
      return { success: true };
    }
    if (message.action === 'CTV_STOCKTAKE_TRANSFER_GET' && url.origin === 'https://cobedenim.mshopkeeper.vn') {
      const data = await api.storage.session.get(KEY);
      return { success: true, bundle: data[KEY] ? Domain.validateBundle(data[KEY]) : null };
    }
    throw new Error('Trang hiện tại không được phép chuyển hoặc nhận phiếu kiểm kê.');
  }
  return { handle };
});
