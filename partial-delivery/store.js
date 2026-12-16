// partial-delivery/store.js
// Centralized repository for "Giao 1 phần" using IndexedDB (Service Worker)
// with atomic transactions, operationId idempotency, and revision conflict detection.

(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    const Domain = require('./domain.js');
    module.exports = factory(Domain);
  } else {
    root.PartialDeliveryStore = factory(root.PartialDeliveryDomain);
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (Domain) {
  'use strict';

  const DB_NAME = 'ctv_partial_delivery_db';
  const DB_VERSION = 3;
  const STORES = {
    RECORDS: 'records',
    EVENTS: 'events',
    OPERATIONS: 'operations',
    PENDING_INTENTS: 'pendingIntents',
    HANDOVER_BATCHES: 'handoverBatches',
    MISA_OUTBOX: 'misaOutbox'
  };

  /**
   * In-memory transactional backend for Node.js tests (simulates IndexedDB persistence across worker restarts
   * when sharing the same backing state object).
   */
  function createMemoryStorageEngine(initialState) {
    const state = initialState || {
      records: new Map(),
      events: new Map(),
      operations: new Map(),
      pendingIntents: new Map(),
      handoverBatches: new Map(),
      misaOutbox: new Map()
    };
    if (!state.handoverBatches) state.handoverBatches = new Map();
    if (!state.misaOutbox) state.misaOutbox = new Map();
    let txQueue = Promise.resolve();

    return {
      _state: state,
      runTransaction(storeNames, mode, fn) {
        const exec = async () => {
          // Snapshot for rollback on error (atomic transaction simulation)
          const snapshots = {};
          if (mode === 'readwrite') {
            for (const name of storeNames) {
              snapshots[name] = new Map(
                Array.from(state[name].entries()).map(([k, v]) => [k, JSON.parse(JSON.stringify(v))])
              );
            }
          }

          const txApi = {
            get(storeName, key) {
              const val = state[storeName].get(key);
              return Promise.resolve(val ? JSON.parse(JSON.stringify(val)) : undefined);
            },
            put(storeName, value) {
              const keyPath =
                storeName === STORES.RECORDS ? 'recordKey' :
                storeName === STORES.EVENTS ? 'eventId' :
                storeName === STORES.OPERATIONS ? 'operationId' :
                storeName === STORES.HANDOVER_BATCHES ? 'batchId' :
                storeName === STORES.MISA_OUTBOX ? 'opId' : 'intentId';
              state[storeName].set(value[keyPath], JSON.parse(JSON.stringify(value)));
              return Promise.resolve(value[keyPath]);
            },
            delete(storeName, key) {
              state[storeName].delete(key);
              return Promise.resolve();
            },
            getAll(storeName) {
              return Promise.resolve(
                Array.from(state[storeName].values()).map(v => JSON.parse(JSON.stringify(v)))
              );
            }
          };

          try {
            return await fn(txApi);
          } catch (err) {
            if (mode === 'readwrite') {
              for (const name of storeNames) {
                state[name] = snapshots[name];
              }
            }
            throw err;
          }
        };

        const p = txQueue.then(exec, exec);
        txQueue = p.catch(() => {});
        return p;
      }
    };
  }

  /**
   * Real IndexedDB backend for Chrome Extension Service Worker.
   */
  function createIndexedDBEngine(idbFactory) {
    const idb = idbFactory || (typeof indexedDB !== 'undefined' ? indexedDB : null);
    if (!idb) {
      throw new Error('IndexedDB không khả dụng trong môi trường này.');
    }

    let dbPromise = null;

    function openDb() {
      if (dbPromise) return dbPromise;
      dbPromise = new Promise((resolve, reject) => {
        const req = idb.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = (event) => {
          const db = event.target.result;
          if (!db.objectStoreNames.contains(STORES.RECORDS)) {
            const recStore = db.createObjectStore(STORES.RECORDS, { keyPath: 'recordKey' });
            recStore.createIndex('by_tenant', ['companyCode', 'branchId'], { unique: false });
            recStore.createIndex('by_refId', 'refId', { unique: false });
          }
          if (!db.objectStoreNames.contains(STORES.EVENTS)) {
            const evtStore = db.createObjectStore(STORES.EVENTS, { keyPath: 'eventId' });
            evtStore.createIndex('by_recordKey', 'recordKey', { unique: false });
          }
          if (!db.objectStoreNames.contains(STORES.OPERATIONS)) {
            db.createObjectStore(STORES.OPERATIONS, { keyPath: 'operationId' });
          }
          if (!db.objectStoreNames.contains(STORES.PENDING_INTENTS)) {
            db.createObjectStore(STORES.PENDING_INTENTS, { keyPath: 'intentId' });
          }
          if (!db.objectStoreNames.contains(STORES.HANDOVER_BATCHES)) {
            db.createObjectStore(STORES.HANDOVER_BATCHES, { keyPath: 'batchId' });
          }
          if (!db.objectStoreNames.contains(STORES.MISA_OUTBOX)) {
            const outboxStore = db.createObjectStore(STORES.MISA_OUTBOX, { keyPath: 'opId' });
            outboxStore.createIndex('by_recordKey', 'recordKey', { unique: false });
          }
        };
        req.onsuccess = () => {
          const db = req.result;
          db.onversionchange = () => {
            db.close();
            dbPromise = null;
          };
          resolve(db);
        };
        req.onerror = () => {
          dbPromise = null;
          reject(req.error || new Error('Không thể mở IndexedDB.'));
        };
      });
      return dbPromise;
    }

    function reqToPromise(req) {
      return new Promise((resolve, reject) => {
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error || new Error('Lỗi thao tác IndexedDB.'));
      });
    }

    return {
      async runTransaction(storeNames, mode, fn) {
        const db = await openDb();
        return new Promise((resolve, reject) => {
          const tx = db.transaction(storeNames, mode);
          let result;
          let fnErr = null;

          const txApi = {
            get(storeName, key) {
              return reqToPromise(tx.objectStore(storeName).get(key));
            },
            put(storeName, value) {
              return reqToPromise(tx.objectStore(storeName).put(value));
            },
            delete(storeName, key) {
              return reqToPromise(tx.objectStore(storeName).delete(key));
            },
            getAll(storeName) {
              return reqToPromise(tx.objectStore(storeName).getAll());
            }
          };

          tx.oncomplete = () => {
            if (fnErr) reject(fnErr);
            else resolve(result);
          };
          tx.onerror = () => reject(fnErr || tx.error || new Error('IndexedDB transaction thất bại.'));
          tx.onabort = () => reject(fnErr || tx.error || new Error('IndexedDB transaction bị hủy.'));

          Promise.resolve()
            .then(() => fn(txApi))
            .then((res) => {
              result = res;
            })
            .catch((err) => {
              fnErr = err;
              try {
                tx.abort();
              } catch (e) {}
            });
        });
      }
    };
  }

  function createRepository(engine) {
    const storage = engine || createIndexedDBEngine();

    async function listRecords(tenant) {
      return storage.runTransaction([STORES.RECORDS], 'readonly', async (tx) => {
        const all = await tx.getAll(STORES.RECORDS);
        if (!tenant) return all;
        return all.filter(
          (r) =>
            (!tenant.companyCode || r.companyCode === tenant.companyCode) &&
            (!tenant.branchId || r.branchId === tenant.branchId)
        );
      });
    }

    async function getRecordWithEvents(recordKey) {
      return storage.runTransaction([STORES.RECORDS, STORES.EVENTS], 'readonly', async (tx) => {
        const record = await tx.get(STORES.RECORDS, recordKey);
        if (!record) return null;
        const allEvents = await tx.getAll(STORES.EVENTS);
        const events = allEvents
          .filter((e) => e.recordKey === recordKey)
          .sort((a, b) => String(a.timestamp).localeCompare(String(b.timestamp)));
        return { record, events };
      });
    }

    async function mutateRecord({ recordKey, operationId, expectedRevision, mutator }) {
      const opId = operationId || Domain.createId('op');
      return storage.runTransaction(
        [STORES.RECORDS, STORES.EVENTS, STORES.OPERATIONS],
        'readwrite',
        async (tx) => {
          const existingOp = await tx.get(STORES.OPERATIONS, opId);
          if (existingOp) {
            const existingRec = await tx.get(STORES.RECORDS, existingOp.recordKey);
            return {
              idempotentReplay: true,
              record: existingRec,
              event: existingOp.eventSnapshot || null
            };
          }

          const current = recordKey ? await tx.get(STORES.RECORDS, recordKey) : null;
          if (expectedRevision !== undefined && expectedRevision !== null) {
            const actualRev = current ? current.revision : 0;
            if (actualRev !== expectedRevision) {
              const err = new Error(
                `Xung đột phiên bản (revision): dữ liệu hiện tại là v${actualRev}, yêu cầu v${expectedRevision}. Vui lòng tải lại.`
              );
              err.code = 'REVISION_CONFLICT';
              throw err;
            }
          }

          const { record, event, alreadyExists } = await mutator(current, tx);
          if (alreadyExists) {
            await tx.put(STORES.OPERATIONS, {
              operationId: opId,
              recordKey: record.recordKey,
              createdAt: new Date().toISOString(),
              eventSnapshot: event || null
            });
            return { idempotentReplay: true, record, event: event || null };
          }

          await tx.put(STORES.RECORDS, record);
          if (event) {
            await tx.put(STORES.EVENTS, event);
          }
          await tx.put(STORES.OPERATIONS, {
            operationId: opId,
            recordKey: record.recordKey,
            createdAt: record.updatedAt,
            eventSnapshot: event || null
          });

          return { idempotentReplay: false, record, event };
        }
      );
    }

    async function createTracking({ invoiceData, tenant, actor, operationId, source, now, shippingConfig }) {
      const validTenant = Domain.assertValidTenant(tenant);
      const snapshot = Domain.normalizeMisaInvoiceData(invoiceData);
      const recordKey = Domain.buildRecordKey({
        companyCode: validTenant.companyCode,
        branchId: validTenant.branchId,
        refId: snapshot.refId
      });

      return mutateRecord({
        recordKey,
        operationId,
        mutator: async (current) => {
          if (current) {
            return { record: current, event: null, alreadyExists: true };
          }
          return Domain.createTrackingRecord({
            invoiceData,
            tenant: validTenant,
            actor,
            operationId,
            now,
            source,
            shippingConfig
          });
        }
      });
    }

    async function reportOutcome({ recordKey, expectedRevision, updates, actor, operationId, note, reason, now }) {
      return mutateRecord({
        recordKey,
        operationId,
        expectedRevision,
        mutator: async (current) => {
          if (!current) throw new Error('Không tìm thấy hồ sơ Giao 1 phần.');
          return Domain.reportLineOutcomes({
            record: current,
            updates,
            actor,
            operationId,
            note,
            reason,
            now
          });
        }
      });
    }

    async function updateRecipient({ recordKey, expectedRevision, recipient, isRecipientSameAsSender, reason, actor, operationId, now }) {
      return mutateRecord({
        recordKey,
        operationId,
        expectedRevision,
        mutator: async (current) => {
          if (!current) throw new Error('Không tìm thấy hồ sơ Giao SG.');
          return Domain.updateRecordRecipient({
            record: current,
            recipient,
            isRecipientSameAsSender,
            reason,
            actor,
            operationId,
            now
          });
        }
      });
    }

    async function updateShippingInfo({ recordKey, expectedRevision, shippingConfig, reason, actor, operationId, now }) {
      return mutateRecord({
        recordKey,
        operationId,
        expectedRevision,
        mutator: async (current) => {
          if (!current) throw new Error('Không tìm thấy hồ sơ Giao SG.');
          return Domain.updateRecordShippingInfo({
            record: current,
            shippingConfig,
            reason,
            actor,
            operationId,
            now
          });
        }
      });
    }

    async function markAllAccepted({ recordKey, expectedRevision, actor, operationId, note, now }) {
      return mutateRecord({
        recordKey,
        operationId,
        expectedRevision,
        mutator: async (current) => {
          if (!current) throw new Error('Không tìm thấy hồ sơ Giao 1 phần.');
          return Domain.markAllAccepted({
            record: current,
            actor,
            operationId,
            note,
            now
          });
        }
      });
    }

    /**
     * Multi-invoice batch receive with per-item result reporting and idempotent retry.
     * Uses deterministic sub-operationId `${operationId}::${item.recordKey}` so retrying
     * after a partial failure never double-adds already-committed lines.
     */
    async function receiveReturnBatch({ items, actor, operationId, note, now }) {
      if (!Array.isArray(items) || items.length === 0) {
        throw new Error('Danh sách nhận hàng trống.');
      }
      const batchOpId = operationId || Domain.createId('batch_rcv');
      const results = [];

      for (const item of items) {
        const subOpId = `${batchOpId}::${item.recordKey}`;
        try {
          const res = await mutateRecord({
            recordKey: item.recordKey,
            operationId: subOpId,
            expectedRevision: item.expectedRevision,
            mutator: async (current) => {
              if (!current) throw new Error(`Không tìm thấy hồ sơ ${item.recordKey}.`);
              return Domain.receiveReturnForRecord({
                record: current,
                lineUpdates: item.lineUpdates,
                actor,
                operationId: subOpId,
                note,
                now
              });
            }
          });
          results.push({
            recordKey: item.recordKey,
            ok: true,
            idempotentReplay: res.idempotentReplay,
            record: res.record,
            event: res.event
          });
        } catch (err) {
          results.push({
            recordKey: item.recordKey,
            ok: false,
            error: err.message || 'Lỗi không xác định'
          });
        }
      }

      return {
        operationId: batchOpId,
        allOk: results.every((r) => r.ok),
        succeededCount: results.filter((r) => r.ok).length,
        failedCount: results.filter((r) => !r.ok).length,
        results
      };
    }

    async function confirmRestock({ recordKey, expectedRevision, lineUpdates, actor, operationId, voucherNo, note, now }) {
      return mutateRecord({
        recordKey,
        operationId,
        expectedRevision,
        mutator: async (current) => {
          if (!current) throw new Error('Không tìm thấy hồ sơ Giao 1 phần.');
          return Domain.confirmRestock({
            record: current,
            lineUpdates,
            actor,
            operationId,
            voucherNo,
            note,
            now
          });
        }
      });
    }

    async function adjustQuantities({ recordKey, expectedRevision, lineId, nextQuantities, reason, actor, operationId, now }) {
      return mutateRecord({
        recordKey,
        operationId,
        expectedRevision,
        mutator: async (current) => {
          if (!current) throw new Error('Không tìm thấy hồ sơ Giao 1 phần.');
          return Domain.adjustLineQuantities({
            record: current,
            lineId,
            nextQuantities,
            reason,
            actor,
            operationId,
            now
          });
        }
      });
    }

    async function reconcileSnapshot({ recordKey, readResult, latestMisaData, actor, operationId, now }) {
      return mutateRecord({
        recordKey,
        operationId,
        mutator: async (current) => {
          if (!current) throw new Error('Không tìm thấy hồ sơ Giao 1 phần.');
          const res = Domain.reconcileWithMisaSnapshot({
            record: current,
            readResult,
            latestMisaData,
            actor,
            operationId,
            now
          });
          if (!res.changed) {
            return { record: current, event: null, alreadyExists: true };
          }
          return { record: res.record, event: res.event };
        }
      });
    }

    async function refreshFromMisaSnapshot({ recordKey, expectedRevision, misaDetail, actor, operationId, now }) {
      return mutateRecord({
        recordKey,
        operationId,
        expectedRevision,
        mutator: async (current) => {
          if (!current) throw new Error('Không tìm thấy hồ sơ Giao SG.');
          const res = Domain.applyMisaRefreshSnapshot({
            record: current,
            misaDetail,
            actor,
            operationId,
            now
          });
          if (!res.changed) {
            return { record: current, event: null, alreadyExists: true };
          }
          return { record: res.record, event: res.event };
        }
      });
    }

    async function markShopHandledExchange({ recordKey, expectedRevision, note, actor, operationId, now }) {
      return mutateRecord({
        recordKey,
        operationId,
        expectedRevision,
        mutator: async (current) => {
          if (!current) throw new Error('Không tìm thấy hồ sơ Giao SG.');
          return Domain.markShopHandledExchange({
            record: current,
            note,
            actor,
            operationId,
            now
          });
        }
      });
    }

    async function observeCancelRequest({ companyCode, branchId, refId, cancelInfo, actor, operationId, now }) {
      const recordKey = Domain.buildRecordKey({ companyCode, branchId, refId });
      const opId = operationId || Domain.createId('op_cancel_req');
      return storage.runTransaction(
        [STORES.RECORDS, STORES.EVENTS, STORES.OPERATIONS],
        'readwrite',
        async (tx) => {
          const existingOp = await tx.get(STORES.OPERATIONS, opId);
          if (existingOp) {
            const existingRec = await tx.get(STORES.RECORDS, existingOp.recordKey);
            return { found: Boolean(existingRec), idempotentReplay: true, record: existingRec || null };
          }
          const current = await tx.get(STORES.RECORDS, recordKey);
          if (!current) {
            // Never create a new Giao 1 phần record when cancelling an untracked invoice
            return { found: false, idempotentReplay: false, record: null };
          }
          const res = Domain.observeCancelRequest({
            record: current,
            cancelInfo,
            actor,
            operationId: opId,
            now
          });
          if (res.changed) {
            await tx.put(STORES.RECORDS, res.record);
            if (res.event) await tx.put(STORES.EVENTS, res.event);
          }
          await tx.put(STORES.OPERATIONS, {
            operationId: opId,
            recordKey,
            createdAt: res.record.updatedAt,
            eventSnapshot: res.event || null
          });
          return { found: true, idempotentReplay: false, record: res.record, event: res.event };
        }
      );
    }

    async function confirmCancel({ recordKey, expectedRevision, source, reason, actor, operationId, now }) {
      return mutateRecord({
        recordKey,
        operationId,
        expectedRevision,
        mutator: async (current) => {
          if (!current) throw new Error('Không tìm thấy hồ sơ Giao 1 phần.');
          const res = Domain.confirmCancel({
            record: current,
            source,
            reason,
            actor,
            operationId,
            now
          });
          if (!res.changed) {
            return { record: current, event: null, alreadyExists: true };
          }
          return { record: res.record, event: res.event };
        }
      });
    }

    async function refreshFromMisaSnapshot({ recordKey, expectedRevision, misaDetail, actor, operationId, now }) {
      return mutateRecord({
        recordKey,
        operationId,
        expectedRevision,
        mutator: async (current) => {
          if (!current) throw new Error('Không tìm thấy hồ sơ Giao SG.');
          const res = Domain.applyMisaRefreshSnapshot({
            record: current,
            misaDetail,
            actor,
            operationId,
            now
          });
          if (!res.changed) {
            return { record: current, event: null, alreadyExists: true };
          }
          return { record: res.record, event: res.event };
        }
      });
    }

    async function confirmGoodsCustody({ recordKey, expectedRevision, custody, archive, reason, actor, operationId, now }) {
      return mutateRecord({
        recordKey,
        operationId,
        expectedRevision,
        mutator: async (current) => {
          if (!current) throw new Error('Không tìm thấy hồ sơ Giao 1 phần.');
          return Domain.confirmGoodsCustody({
            record: current,
            custody,
            archive,
            reason,
            actor,
            operationId,
            now
          });
        }
      });
    }

    async function undoHandover({ recordKey, expectedRevision, reason, actor, operationId, now }) {
      return mutateRecord({
        recordKey,
        operationId,
        expectedRevision,
        mutator: async (current) => {
          if (!current) throw new Error('Không tìm thấy hồ sơ Giao SG.');
          return Domain.undoHandover({
            record: current,
            reason,
            actor,
            operationId,
            now
          });
        }
      });
    }

    async function handoverBatch({ items, batchId, handedOverAt, actor, operationId, tenant }) {
      if (!Array.isArray(items) || items.length === 0) {
        throw new Error('Vui lòng chọn ít nhất một đơn để bàn giao.');
      }
      const validTenant = Domain.assertValidTenant(tenant);
      const opId = operationId || Domain.createId('op_handover_batch');
      const bId = batchId || Domain.createId('batch_hg');
      const ts = handedOverAt || new Date().toISOString();

      return storage.runTransaction(
        [STORES.RECORDS, STORES.EVENTS, STORES.OPERATIONS, STORES.HANDOVER_BATCHES],
        'readwrite',
        async (tx) => {
          const existingOp = await tx.get(STORES.OPERATIONS, opId);
          if (existingOp && existingOp.batchId) {
            const existingBatch = await tx.get(STORES.HANDOVER_BATCHES, existingOp.batchId);
            const recs = [];
            for (const rk of (existingBatch && existingBatch.recordKeys) || []) {
              const r = await tx.get(STORES.RECORDS, rk);
              if (r) recs.push(r);
            }
            return { idempotentReplay: true, batch: existingBatch, records: recs };
          }

          // Guard: check for any open previous delivery shift or unresolved orphan handed-over records in the SAME transaction
          const allRecordsInTx = await tx.getAll(STORES.RECORDS);
          const allBatchesInTx = await tx.getAll(STORES.HANDOVER_BATCHES);
          const shiftState = Domain.evaluateDeliveryShiftState({
            records: allRecordsInTx,
            batches: allBatchesInTx,
            tenant: validTenant
          });

          for (const emptyShift of shiftState.voidableEmptyShifts || []) {
            const emptyBatch = allBatchesInTx.find((b) => b && b.batchId === emptyShift.batchId);
            if (emptyBatch) {
              const voidRes = Domain.completeDeliveryShift({
                batch: emptyBatch,
                records: allRecordsInTx,
                actor,
                operationId: `${opId}::void::${emptyBatch.batchId}`,
                now: ts
              });
              await tx.put(STORES.HANDOVER_BATCHES, voidRes.batch);
              await tx.put(STORES.EVENTS, voidRes.event);
            }
          }

          if (shiftState.hasBlockingShift) {
            const err = new Error(shiftState.blockingReason);
            err.code = 'PREVIOUS_DELIVERY_SHIFT_OPEN';
            err.payload = {
              openShiftCount: shiftState.openShifts.length,
              unresolvedCount: shiftState.totalUnresolvedCount,
              openBatchIds: shiftState.openShifts.map((s) => s.batchId),
              orphanCount: shiftState.orphanUnresolvedRecords.length
            };
            throw err;
          }

          const updatedRecords = [];
          const createdEvents = [];
          let totalItems = 0;
          let totalCodKnown = 0;
          let missingCodCount = 0;

          for (const item of items) {
            const current = await tx.get(STORES.RECORDS, item.recordKey);
            if (!current) {
              throw new Error(`Không tìm thấy hồ sơ ${item.recordKey}.`);
            }
            if (current.companyCode !== validTenant.companyCode || current.branchId !== validTenant.branchId) {
              throw new Error(`Hóa đơn ${current.refNo} thuộc chi nhánh khác.`);
            }
            if (item.expectedRevision !== undefined && item.expectedRevision !== null && current.revision !== item.expectedRevision) {
              const err = new Error(
                `Hóa đơn ${current.refNo} đã thay đổi ở tab khác (v${current.revision} ≠ v${item.expectedRevision}). Vui lòng tải lại.`
              );
              err.code = 'REVISION_CONFLICT';
              throw err;
            }

            const res = Domain.handoverRecordToShipper({
              record: current,
              batchId: bId,
              handedOverAt: ts,
              actor,
              operationId: `${opId}::${current.recordKey}`
            });
            updatedRecords.push(res.record);
            createdEvents.push(res.event);

            for (const l of current.lines || []) totalItems += l.sentQty;
            const sc = current.shippingConfig;
            if (sc && sc.totalCod !== null && sc.totalCod !== undefined) {
              totalCodKnown += Number(sc.totalCod) || 0;
            } else {
              missingCodCount += 1;
            }
          }

          const batch = {
            batchId: bId,
            companyCode: validTenant.companyCode,
            branchId: validTenant.branchId,
            handedOverAt: ts,
            actor,
            status: Domain.SHIFT_STATUS.OPEN,
            revision: 1,
            completedAt: null,
            completedBy: null,
            recordKeys: updatedRecords.map((r) => r.recordKey),
            refNos: updatedRecords.map((r) => r.refNo),
            totalItems,
            totalCodKnown,
            missingCodCount
          };

          for (const rec of updatedRecords) await tx.put(STORES.RECORDS, rec);
          for (const evt of createdEvents) await tx.put(STORES.EVENTS, evt);
          await tx.put(STORES.HANDOVER_BATCHES, batch);
          await tx.put(STORES.OPERATIONS, {
            operationId: opId,
            batchId: bId,
            recordKey: updatedRecords[0].recordKey,
            createdAt: ts
          });

          return { idempotentReplay: false, batch, records: updatedRecords };
        }
      );
    }

    async function listHandoverBatches(tenant) {
      return storage.runTransaction([STORES.HANDOVER_BATCHES], 'readonly', async (tx) => {
        const all = await tx.getAll(STORES.HANDOVER_BATCHES);
        const filtered = !tenant
          ? all
          : all.filter(
              (b) =>
                (!tenant.companyCode || b.companyCode === tenant.companyCode) &&
                (!tenant.branchId || b.branchId === tenant.branchId)
            );
        return filtered.sort((a, b) => String(b.handedOverAt).localeCompare(String(a.handedOverAt)));
      });
    }

    async function closeDeliveryShift({ batchId, actor, operationId, note, now, tenant }) {
      const bId = String(batchId || '').trim();
      if (!bId) throw new Error('Thiếu mã ca giao (batchId).');
      const opId = operationId || Domain.createId('op_close_shift');
      const ts = now || new Date().toISOString();

      return storage.runTransaction(
        [STORES.RECORDS, STORES.EVENTS, STORES.OPERATIONS, STORES.HANDOVER_BATCHES],
        'readwrite',
        async (tx) => {
          const existingOp = await tx.get(STORES.OPERATIONS, opId);
          if (existingOp && existingOp.batchId) {
            const existingBatch = await tx.get(STORES.HANDOVER_BATCHES, existingOp.batchId);
            return { idempotentReplay: true, batch: existingBatch };
          }

          const batch = await tx.get(STORES.HANDOVER_BATCHES, bId);
          if (!batch) {
            throw new Error(`Không tìm thấy ca giao ${bId}.`);
          }
          if (tenant && tenant.companyCode && tenant.branchId) {
            if (batch.companyCode !== tenant.companyCode || batch.branchId !== tenant.branchId) {
              throw new Error(`Ca giao ${bId} thuộc chi nhánh khác.`);
            }
          }
          if (batch.status === Domain.SHIFT_STATUS.COMPLETED) {
            return { idempotentReplay: true, alreadyCompleted: true, batch };
          }

          const allRecords = await tx.getAll(STORES.RECORDS);
          const tenantRecords = allRecords.filter(
            (r) => r && r.companyCode === batch.companyCode && r.branchId === batch.branchId
          );

          const res = Domain.completeDeliveryShift({
            batch,
            records: tenantRecords,
            actor,
            operationId: opId,
            note,
            now: ts
          });

          await tx.put(STORES.HANDOVER_BATCHES, res.batch);
          await tx.put(STORES.EVENTS, res.event);
          await tx.put(STORES.OPERATIONS, {
            operationId: opId,
            batchId: res.batch.batchId,
            recordKey: res.event.recordKey,
            createdAt: ts
          });

          return { idempotentReplay: false, voided: res.voided, batch: res.batch, event: res.event };
        }
      );
    }
    async function savePendingIntent(intent) {
      if (!intent || !intent.intentId) throw new Error('Thiếu intentId.');
      return storage.runTransaction([STORES.PENDING_INTENTS], 'readwrite', async (tx) => {
        await tx.put(STORES.PENDING_INTENTS, intent);
        return intent;
      });
    }

    async function getPendingIntents(tenant) {
      return storage.runTransaction([STORES.PENDING_INTENTS], 'readonly', async (tx) => {
        const all = await tx.getAll(STORES.PENDING_INTENTS);
        if (!tenant) return all;
        return all.filter(
          (i) =>
            (!tenant.companyCode || i.companyCode === tenant.companyCode) &&
            (!tenant.branchId || i.branchId === tenant.branchId)
        );
      });
    }

    async function getPendingIntentById(intentId) {
      if (!intentId) return null;
      return storage.runTransaction([STORES.PENDING_INTENTS], 'readonly', async (tx) => {
        return (await tx.get(STORES.PENDING_INTENTS, intentId)) || null;
      });
    }

    async function deletePendingIntent(intentId) {
      return storage.runTransaction([STORES.PENDING_INTENTS], 'readwrite', async (tx) => {
        await tx.delete(STORES.PENDING_INTENTS, intentId);
        return true;
      });
    }

    async function exportBackup(tenant) {
      return storage.runTransaction([STORES.RECORDS, STORES.EVENTS, STORES.HANDOVER_BATCHES], 'readonly', async (tx) => {
        const allRecords = await tx.getAll(STORES.RECORDS);
        const allEvents = await tx.getAll(STORES.EVENTS);
        const allBatches = await tx.getAll(STORES.HANDOVER_BATCHES);
        const records = tenant
          ? allRecords.filter(
              (r) =>
                (!tenant.companyCode || r.companyCode === tenant.companyCode) &&
                (!tenant.branchId || r.branchId === tenant.branchId)
            )
          : allRecords;
        const handoverBatches = tenant
          ? allBatches.filter(
              (b) =>
                (!tenant.companyCode || b.companyCode === tenant.companyCode) &&
                (!tenant.branchId || b.branchId === tenant.branchId)
            )
          : allBatches;
        const recordKeys = new Set(records.map((r) => r.recordKey));
        const batchIds = new Set(handoverBatches.map((b) => b.batchId));
        const events = allEvents.filter((e) => recordKeys.has(e.recordKey) || batchIds.has(e.recordKey));

        return {
          schemaVersion: Domain.SCHEMA_VERSION,
          exportedAt: new Date().toISOString(),
          tenant: tenant || null,
          records,
          events,
          handoverBatches
        };
      });
    }

    async function importBackup({ payload, expectedTenant, mode }) {
      return storage.runTransaction([STORES.RECORDS, STORES.EVENTS, STORES.HANDOVER_BATCHES], 'readwrite', async (tx) => {
        const existingAll = await tx.getAll(STORES.RECORDS);
        const existingMap = {};
        for (const r of existingAll) {
          existingMap[r.recordKey] = r;
        }

        const validation = Domain.validateBackupPayload(payload, expectedTenant, existingMap);
        if (validation.conflicts.length > 0 && mode !== 'overwrite_conflicts') {
          return {
            imported: false,
            conflicts: validation.conflicts
          };
        }

        let importedRecords = 0;
        for (const rec of payload.records) {
          const existing = existingMap[rec.recordKey];
          if (existing && existing.revision > rec.revision && mode !== 'overwrite_conflicts') {
            continue;
          }
          await tx.put(STORES.RECORDS, rec);
          importedRecords += 1;
        }

        let importedEvents = 0;
        for (const evt of payload.events) {
          if (!evt || !evt.eventId) continue;
          const existingEvt = await tx.get(STORES.EVENTS, evt.eventId);
          if (!existingEvt) {
            await tx.put(STORES.EVENTS, evt);
            importedEvents += 1;
          }
        }

        let importedBatches = 0;
        if (Array.isArray(payload.handoverBatches)) {
          for (const b of payload.handoverBatches) {
            if (!b || !b.batchId) continue;
            const existingB = await tx.get(STORES.HANDOVER_BATCHES, b.batchId);
            if (existingB && mode !== 'overwrite_conflicts') {
              if (existingB.status === Domain.SHIFT_STATUS.COMPLETED && b.status !== Domain.SHIFT_STATUS.COMPLETED) {
                continue;
              }
              if ((existingB.revision || 1) > (b.revision || 1)) {
                continue;
              }
            }
            await tx.put(STORES.HANDOVER_BATCHES, b);
            importedBatches += 1;
          }
        }

        return {
          imported: true,
          importedRecords,
          importedEvents,
          importedBatches,
          conflicts: validation.conflicts
        };
      });
    }

    function sanitizeOutboxEntry(entry) {
      if (!entry || typeof entry !== 'object') throw new Error('Outbox entry không hợp lệ.');
      const copy = JSON.parse(JSON.stringify(entry));
      delete copy.token;
      delete copy.authorization;
      delete copy.cookie;
      delete copy.headers;
      return copy;
    }

    async function saveMisaOutbox(entry) {
      const clean = sanitizeOutboxEntry(entry);
      return storage.runTransaction([STORES.MISA_OUTBOX], 'readwrite', async (tx) => {
        await tx.put(STORES.MISA_OUTBOX, clean);
        return clean;
      });
    }

    async function getMisaOutbox(opId) {
      return storage.runTransaction([STORES.MISA_OUTBOX], 'readonly', async (tx) => {
        return (await tx.get(STORES.MISA_OUTBOX, opId)) || null;
      });
    }

    async function listMisaOutbox({ tenant, recordKey, refId } = {}) {
      return storage.runTransaction([STORES.MISA_OUTBOX], 'readonly', async (tx) => {
        const all = await tx.getAll(STORES.MISA_OUTBOX);
        return all
          .filter((x) => {
            if (tenant && x.tenant) {
              if (x.tenant.companyCode !== tenant.companyCode || x.tenant.branchId !== tenant.branchId) return false;
            }
            if (recordKey && x.recordKey !== recordKey) return false;
            if (refId && x.refId !== refId) return false;
            return true;
          })
          .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
      });
    }

    async function commitMisaAmendmentFromOutbox({ opId, verifiedSnapshot, expectedRevision, actor, now }) {
      return storage.runTransaction(
        [STORES.RECORDS, STORES.EVENTS, STORES.OPERATIONS, STORES.MISA_OUTBOX],
        'readwrite',
        async (tx) => {
          const outbox = await tx.get(STORES.MISA_OUTBOX, opId);
          if (!outbox) throw new Error('Không tìm thấy outbox operation.');

          const existingOp = await tx.get(STORES.OPERATIONS, opId);
          if (existingOp) {
            const existingRec = await tx.get(STORES.RECORDS, existingOp.recordKey);
            return { idempotentReplay: true, record: existingRec, outbox };
          }

          const current = await tx.get(STORES.RECORDS, outbox.recordKey);
          if (!current) throw new Error('Không tìm thấy hồ sơ local để hoàn tất cập nhật.');
          if (expectedRevision !== undefined && expectedRevision !== null && current.revision !== expectedRevision) {
            const err = new Error(`Hồ sơ đã thay đổi (v${current.revision} ≠ v${expectedRevision}).`);
            err.code = 'REVISION_CONFLICT';
            throw err;
          }

          const updates = (outbox.localOutcome && outbox.localOutcome.updates) || [];
          const reason = (outbox.localOutcome && outbox.localOutcome.reason) || outbox.reason || 'Cập nhật hóa đơn MISA';
          const res = Domain.applyMisaAmendmentVerified({
            record: current,
            misaSnapshot: verifiedSnapshot || outbox.intendedAfter,
            updates,
            reason,
            actor: actor || outbox.actor,
            operationId: opId,
            now
          });

          const ts = now || new Date().toISOString();
          const nextOutbox = {
            ...outbox,
            status: 'verified',
            verifiedSnapshot: verifiedSnapshot || outbox.intendedAfter,
            updatedAt: ts
          };

          await tx.put(STORES.RECORDS, res.record);
          if (res.event) await tx.put(STORES.EVENTS, res.event);
          await tx.put(STORES.MISA_OUTBOX, nextOutbox);
          await tx.put(STORES.OPERATIONS, {
            operationId: opId,
            recordKey: res.record.recordKey,
            type: Domain.EVENT_TYPES.MISA_AMENDMENT_VERIFIED,
            timestamp: ts
          });

          return { idempotentReplay: false, record: res.record, event: res.event, outbox: nextOutbox };
        }
      );
    }

    return {
      listRecords,
      getRecordWithEvents,
      createTracking,
      reportOutcome,
      updateRecipient,
      updateShippingInfo,
      handoverBatch,
      listHandoverBatches,
      closeDeliveryShift,
      undoHandover,
      markAllAccepted,
      receiveReturnBatch,
      confirmRestock,
      adjustQuantities,
      reconcileSnapshot,
      refreshFromMisaSnapshot,
      markShopHandledExchange,
      observeCancelRequest,
      confirmCancel,
      confirmGoodsCustody,
      savePendingIntent,
      getPendingIntents,
      getPendingIntentById,
      deletePendingIntent,
      saveMisaOutbox,
      getMisaOutbox,
      listMisaOutbox,
      commitMisaAmendmentFromOutbox,
      exportBackup,
      importBackup
    };
  }

  return {
    DB_NAME,
    DB_VERSION,
    STORES,
    createMemoryStorageEngine,
    createIndexedDBEngine,
    createRepository
  };
});
