document.addEventListener('DOMContentLoaded', () => {
  const button = document.getElementById('btn-open-stocktake');
  const feedback = document.getElementById('stocktake-popup-feedback');
  button.addEventListener('click', async () => {
    button.disabled = true; feedback.hidden = true;
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab?.id || !tab.url) throw new Error('Không đọc được tab đang mở.');
      const url = new URL(tab.url);
      const misa = url.origin === 'https://cobedenim.mshopkeeper.vn';
      const reports = ['https://tra-cuu-misa.pages.dev', 'http://localhost:3000', 'http://127.0.0.1:3000'].includes(url.origin) &&
        /^\/admin-reports(?:\.html)?\/?$/.test(url.pathname);
      if (!misa && !reports) throw new Error('Mở tab MISA của shop hoặc trang quản trị báo cáo tra cứu, rồi bấm lại nút này.');
      let result;
      try { result = await chrome.tabs.sendMessage(tab.id, { action: 'CTV_STOCKTAKE_OPEN' }, { frameId: 0 }); }
      catch (_) { throw new Error('Hãy tải lại tab sau khi Reload extension, rồi mở lại chức năng kiểm kê. Hoàn tất phiếu đang soạn trước khi tải lại.'); }
      if (!result?.success) throw new Error(result?.error || 'Chưa mở được bảng kiểm kê.');
      window.close();
    } catch (error) {
      feedback.textContent = error.message || 'Không mở được bảng kiểm kê.'; feedback.hidden = false;
    } finally { button.disabled = false; }
  });
});
