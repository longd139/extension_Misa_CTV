const assert = require('assert');
const fs = require('fs');
const path = require('path');
const UI = require('./partial-delivery/ui.js');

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
  console.log('=== KIỂM THỬ QUẢN LÝ & HIỂN THỊ PHIÊN BẢN EXTENSION ===\n');

  await runTest('1. manifest.json hợp lệ, MV3, version >= 1.0.1 đúng chuẩn Chrome MV3', async () => {
    const raw = fs.readFileSync(path.join(__dirname, 'manifest.json'), 'utf8');
    const manifest = JSON.parse(raw);
    assert.strictEqual(manifest.manifest_version, 3);
    assert.ok(/^\d+\.\d+\.\d+$/.test(manifest.version));
    const [maj, min, patch] = manifest.version.split('.').map(Number);
    assert.ok(maj > 1 || (maj === 1 && (min > 0 || patch >= 1)), `Version ${manifest.version} phải >= 1.0.1`);
  });

  await runTest('2. UI Giao SG đọc động chrome.runtime.getManifest().version và fallback Demo ngoài extension', async () => {
    const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, 'manifest.json'), 'utf8'));
    const modalStub = {
      id: 'pd-modal-root',
      className: '',
      innerHTML: '',
      addEventListener() {},
      querySelector() { return null; },
      querySelectorAll() { return []; }
    };
    const prevDoc = global.document;
    const prevChrome = global.chrome;
    global.document = { body: { appendChild() {} }, createElement() { return modalStub; } };

    try {
      // Case A: Outside extension -> fallback "Demo"
      delete global.chrome;
      const uiDemo = UI.createController({
        api: { listRecords: async () => [], getPendingIntents: async () => [] },
        getActor: () => ({ name: 'NV01' }),
        getTenant: () => ({ companyCode: 'cobedenim', branchId: 'b1' }),
        autoCaptureVerified: true
      });
      uiDemo.openModal();
      await new Promise((r) => setTimeout(r, 15));
      assert.ok(modalStub.innerHTML.includes('Giao SG · Demo — 0 chờ bàn giao · 0 đang giao'));

      // Case B: Inside extension -> dynamic version from chrome.runtime.getManifest()
      global.chrome = { runtime: { getManifest: () => ({ version: manifest.version }) } };
      const uiExt = UI.createController({
        api: { listRecords: async () => [], getPendingIntents: async () => [] },
        getActor: () => ({ name: 'NV01' }),
        getTenant: () => ({ companyCode: 'cobedenim', branchId: 'b1' }),
        autoCaptureVerified: true
      });
      uiExt.openModal();
      await new Promise((r) => setTimeout(r, 15));
      assert.ok(modalStub.innerHTML.includes(`Giao SG · v${manifest.version} — 0 chờ bàn giao · 0 đang giao`));
    } finally {
      global.document = prevDoc;
      if (prevChrome === undefined) delete global.chrome;
      else global.chrome = prevChrome;
    }
  });
}

main();
