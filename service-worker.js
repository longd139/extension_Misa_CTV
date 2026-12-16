// service-worker.js - Background service worker for CTV Price Extension

importScripts('partial-delivery/domain.js', 'partial-delivery/store.js');
importScripts('content/stocktake-worker.entry.js');
importScripts('partial-delivery/line-tools.js');

const pdRepo = self.PartialDeliveryStore.createRepository(
  self.PartialDeliveryStore.createIndexedDBEngine()
);

chrome.runtime.onInstalled.addListener(async (details) => {
  console.log('[CTV Extension] Extension installed/updated:', details.reason);
  
  // Initialize default storage structure if empty
  const { ctvPrices = {} } = await chrome.storage.local.get('ctvPrices');
  if (Object.keys(ctvPrices).length === 0) {
    await chrome.storage.local.set({
      ctvPrices: {},
      settings: {
        enabled: true,
        showSummaryBar: true
      }
    });
  }
});

// Listen for messages from content scripts or popup
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.action === 'CTV_STOCKTAKE_TRANSFER_SET' || message?.action === 'CTV_STOCKTAKE_TRANSFER_GET') {
    self.CTVStocktakeTransfer.handle(message, sender, chrome)
      .then(sendResponse).catch(error => sendResponse({ success: false, error: error.message }));
    return true;
  }
  if (message.action === 'PING') {
    sendResponse({ status: 'PONG' });
    return true;
  }

  // Download directly into specified subfolder without zip
  if (message.action === 'DOWNLOAD_TO_FOLDER') {
    const { url, filename } = message;
    chrome.downloads.download({
      url: url,
      filename: filename, // e.g. "29.11-1.12/CTV Ngọc Lý.xlsx"
      saveAs: false,
      conflictAction: 'overwrite'
    }, (downloadId) => {
      if (chrome.runtime.lastError) {
        console.warn('[CTV ServiceWorker] Download error:', chrome.runtime.lastError);
        sendResponse({ success: false, error: chrome.runtime.lastError.message });
      } else {
        sendResponse({ success: true, downloadId });
      }
    });
    return true; // Keep message channel open for async response
  }

  // Open download folder or highlight downloaded file in file explorer (like os.startfile)
  if (message.action === 'SHOW_DOWNLOAD_FOLDER') {
    try {
      if (message.downloadId) {
        chrome.downloads.show(message.downloadId);
      } else if (typeof chrome.downloads.showDefaultFolder === 'function') {
        chrome.downloads.showDefaultFolder();
      }
      sendResponse({ success: true });
    } catch (err) {
      console.warn('[CTV ServiceWorker] show folder error:', err);
      sendResponse({ success: false, error: err.message });
    }
    return true;
  }

  // Partial Delivery ("Giao 1 phần") centralized repository handlers
  if (message && typeof message.action === 'string' && message.action.startsWith('PD_')) {
    (async () => {
      try {
        const p = message.payload || {};
        let data;
        switch (message.action) {
          case 'PD_LIST_RECORDS':
            data = await pdRepo.listRecords(p.tenant);
            break;
          case 'PD_GET_PRODUCT_IMAGES':
            data = await self.PartialDeliveryLineTools.fetchImages(p.skus);
            break;
          case 'PD_GET_RECORD':
            data = await pdRepo.getRecordWithEvents(p.recordKey);
            break;
          case 'PD_CREATE_TRACKING':
            data = await pdRepo.createTracking(p);
            break;
          case 'PD_REPORT_OUTCOME':
            data = await pdRepo.reportOutcome(p);
            break;
          case 'PD_UPDATE_RECIPIENT':
            data = await pdRepo.updateRecipient(p);
            break;
          case 'PD_UPDATE_SHIPPING_INFO':
            data = await pdRepo.updateShippingInfo(p);
            break;
          case 'PD_HANDOVER_BATCH':
            data = await pdRepo.handoverBatch(p);
            break;
          case 'PD_LIST_HANDOVER_BATCHES':
            data = await pdRepo.listHandoverBatches(p.tenant);
            break;
          case 'PD_CLOSE_DELIVERY_SHIFT':
            data = await pdRepo.closeDeliveryShift(p);
            break;
          case 'PD_UNDO_HANDOVER':
            data = await pdRepo.undoHandover(p);
            break;
          case 'PD_MARK_ALL_ACCEPTED':
            data = await pdRepo.markAllAccepted(p);
            break;
          case 'PD_RECEIVE_BATCH':
            data = await pdRepo.receiveReturnBatch(p);
            break;
          case 'PD_CONFIRM_RESTOCK':
            data = await pdRepo.confirmRestock(p);
            break;
          case 'PD_ADJUST_QUANTITIES':
            data = await pdRepo.adjustQuantities(p);
            break;
          case 'PD_RECONCILE':
            data = await pdRepo.reconcileSnapshot(p);
            break;
          case 'PD_REFRESH_FROM_MISA':
            data = await pdRepo.refreshFromMisaSnapshot(p);
            break;
          case 'PD_MARK_SHOP_EXCHANGE':
            data = await pdRepo.markShopHandledExchange(p);
            break;
          case 'PD_OBSERVE_CANCEL_REQUEST':
            data = await pdRepo.observeCancelRequest(p);
            break;
          case 'PD_CONFIRM_CANCEL':
            data = await pdRepo.confirmCancel(p);
            break;
          case 'PD_CONFIRM_GOODS_CUSTODY':
            data = await pdRepo.confirmGoodsCustody(p);
            break;
          case 'PD_SAVE_INTENT':
            data = await pdRepo.savePendingIntent(p.intent);
            break;
          case 'PD_GET_INTENTS':
            data = await pdRepo.getPendingIntents(p.tenant);
            break;
          case 'PD_GET_INTENT':
            data = await pdRepo.getPendingIntentById(p.intentId);
            break;
          case 'PD_DELETE_INTENT':
            data = await pdRepo.deletePendingIntent(p.intentId);
            break;
          case 'PD_SAVE_MISA_OUTBOX':
            data = await pdRepo.saveMisaOutbox(p.entry);
            break;
          case 'PD_GET_MISA_OUTBOX':
            data = await pdRepo.getMisaOutbox(p.opId);
            break;
          case 'PD_LIST_MISA_OUTBOX':
            data = await pdRepo.listMisaOutbox(p);
            break;
          case 'PD_COMMIT_MISA_AMENDMENT':
            data = await pdRepo.commitMisaAmendmentFromOutbox(p);
            break;
          case 'PD_EXPORT_BACKUP':
            data = await pdRepo.exportBackup(p.tenant);
            break;
          case 'PD_IMPORT_BACKUP':
            data = await pdRepo.importBackup(p);
            break;
          case 'PD_FETCH_LEGACY_ADDRESS': {
            const url = String(p.url || '');
            if (!url.startsWith('https://provinces.open-api.vn/api/v1/')) {
              throw new Error('URL địa chỉ không hợp lệ.');
            }
            const res = await fetch(url, { method: 'GET', credentials: 'omit' });
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            data = await res.json();
            break;
          }
          default:
            throw new Error(`Unknown PD action: ${message.action}`);
        }
        sendResponse({ success: true, data });
      } catch (err) {
        sendResponse({ success: false, error: err.message || 'Lỗi xử lý dữ liệu Giao 1 phần', code: err.code || '', payload: err.payload || null });
      }
    })();
    return true;
  }

  return true;
});
