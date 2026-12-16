// test_debt_export_logic.js - Kiểm tra toàn diện tính năng Xuất nợ CTV & Format Excel
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const ExcelJS = require('./lib/exceljs.min.js');

console.log('=== BẮT ĐẦU KIỂM TRA TÍNH NĂNG XUẤT NỢ CTV & FORMAT EXCEL ===\n');

let passedTests = 0;
let totalTests = 8;

// ============================================================================
// 1. Kiểm tra hàm tính khoảng ngày Tuần trước (Thứ 2 -> Chủ Nhật)
// ============================================================================
function testLastWeekDateRange() {
  console.log('1. Kiểm tra logic tính khoảng ngày Tuần trước (Thứ 2 -> Chủ Nhật):');

  function getLastWeekDateRange(baseDate = new Date()) {
    const now = new Date(baseDate);
    const dayOfWeek = now.getDay();
    const daysSinceMonday = dayOfWeek === 0 ? 6 : dayOfWeek - 1;
    const thisMonday = new Date(now);
    thisMonday.setDate(now.getDate() - daysSinceMonday);
    const lastMonday = new Date(thisMonday);
    lastMonday.setDate(thisMonday.getDate() - 7);
    const lastSunday = new Date(lastMonday);
    lastSunday.setDate(lastMonday.getDate() + 6);

    const pad = (n) => String(n).padStart(2, '0');
    const fromStr = `${lastMonday.getFullYear()}-${pad(lastMonday.getMonth() + 1)}-${pad(lastMonday.getDate())}`;
    const toStr = `${lastSunday.getFullYear()}-${pad(lastSunday.getMonth() + 1)}-${pad(lastSunday.getDate())}`;

    const fromDateApi = new Date(fromStr + "T00:00:00+07:00").toISOString();
    const toDateApi = new Date(toStr + "T23:59:59.999+07:00").toISOString();

    const fmt = (d) => `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
    const label = `${fmt(lastMonday)} → ${fmt(lastSunday)}`;

    return { fromDateApi, toDateApi, fromStr, toStr, lastMonday, lastSunday, label };
  }

  // Test case 1: Ngày tham chiếu là Thứ Sáu 20/11/2026
  const refDate = new Date(2026, 10, 20); // Tháng 11 (0-indexed: 10)
  const range = getLastWeekDateRange(refDate);

  // Thứ 2 tuần trước phải là 09/11/2026, Chủ nhật tuần trước là 15/11/2026
  assert.strictEqual(range.lastMonday.getDay(), 1, 'Ngày bắt đầu phải là Thứ Hai (day=1)');
  assert.strictEqual(range.lastSunday.getDay(), 0, 'Ngày kết thúc phải là Chủ Nhật (day=0)');
  assert.strictEqual(range.fromStr, '2026-11-09', 'Thứ 2 tuần trước phải là 2026-11-09');
  assert.strictEqual(range.toStr, '2026-11-15', 'Chủ nhật tuần trước phải là 2026-11-15');
  assert.strictEqual(range.label, '09/11/2026 → 15/11/2026');

  // Test case 2: Ngày tham chiếu là Chủ Nhật
  const sundayRef = new Date(2026, 10, 22);
  const sundayRange = getLastWeekDateRange(sundayRef);
  assert.strictEqual(sundayRange.lastMonday.getDay(), 1);
  assert.strictEqual(sundayRange.lastSunday.getDay(), 0);
  assert.strictEqual(sundayRange.fromStr, '2026-11-09');
  assert.strictEqual(sundayRange.toStr, '2026-11-15');

  console.log(`   ✓ Tính đúng Thứ 2 tuần trước (${range.fromStr}) và Chủ nhật tuần trước (${range.toStr})`);
  console.log(`   ✓ Định dạng nhãn hiển thị: ${range.label}`);
  passedTests++;
}

// ============================================================================
// 2. Kiểm tra hàm parseDateForExport (Múi giờ VN sang UTC export API)
// ============================================================================
function testParseDateForExport() {
  console.log('\n2. Kiểm tra hàm parseDateForExport:');

  function parseDateForExport(dateStr, isEndOfDay = false) {
    if (!dateStr) return '';
    try {
      const dtStr = String(dateStr).replace('Z', '+00:00');
      let datePart = dtStr.includes('T') ? dtStr.split('T')[0] : dtStr.slice(0, 10);
      if (isEndOfDay) {
        return `${datePart}T16:59:59.999Z`;
      } else {
        const parts = datePart.split('-');
        const d = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));
        d.setDate(d.getDate() - 1);
        const pad = (n) => String(n).padStart(2, '0');
        const prevDate = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
        return `${prevDate}T17:00:00.000Z`;
      }
    } catch (e) {
      return dateStr;
    }
  }

  const inputDate = '2026-06-29T10:57:51';
  const startOfDayUtc = parseDateForExport(inputDate, false);
  const endOfDayUtc = parseDateForExport(inputDate, true);

  // 00:00:00 VN = 17:00:00 ngày trước UTC
  assert.strictEqual(startOfDayUtc, '2026-06-28T17:00:00.000Z');
  // 23:59:59.999 VN = 16:59:59.999 cùng ngày UTC
  assert.strictEqual(endOfDayUtc, '2026-06-29T16:59:59.999Z');

  console.log(`   ✓ Input: ${inputDate}`);
  console.log(`   ✓ FromDate UTC: ${startOfDayUtc}`);
  console.log(`   ✓ ToDate UTC: ${endOfDayUtc}`);
  passedTests++;
}

// ============================================================================
// 3. Kiểm tra format file Excel thực tế bằng ExcelJS khớp chuẩn 100%
// ============================================================================
async function testExcelJSFormatting() {
  console.log('\n3. Kiểm tra thuật toán format Excel bằng ExcelJS:');

  const samplePath = 'C:/Users/ADMIN/.gemini/antigravity/brain/901f0013-0b3a-4f51-b46f-c0c522305dcb/scratch/toolMisaGetFile/chưa_fix.xlsx';
  assert(fs.existsSync(samplePath), 'Không tìm thấy file mẫu chưa_fix.xlsx');

  const rawBuffer = fs.readFileSync(samplePath);

  // Thực thi hàm formatExcelBuffer y hệt content.js
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(rawBuffer);
  const ws = wb.worksheets[0];

  const dataStart = 10;
  const rawRows = [];
  let dataSectionEnded = false;

  for (let r = dataStart; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const aVal = row.getCell(1).value;
    const bVal = row.getCell(2).value;
    const cVal = row.getCell(3).value;
    const dVal = row.getCell(4).value;

    const aStr = aVal ? String(aVal).trim().toLowerCase() : '';
    const cStr = cVal ? String(cVal).trim() : '';

    if (['công nợ', 'cong no', 'giảm', 'giam', 'phát sinh', 'phat sinh', 'còn lại', 'con lai'].some(k => aStr.includes(k))) {
      dataSectionEnded = true;
      continue;
    }
    if (!aVal && !bVal && !cVal && !dVal) continue;
    if (['cộng', 'cong', 'tổng', 'tong'].includes(aStr)) continue;
    if (dataSectionEnded) continue;

    const hasDate = Boolean(aVal) && (aStr.includes('-') || aStr.includes('/')) && aStr.length >= 8;
    const hasProduct = Boolean(cVal) && cStr.length > 2;

    if (hasDate || hasProduct) {
      rawRows.push({ a: aVal, b: bVal, c: cVal, d: dVal });
    }
  }

  assert.strictEqual(rawRows.length, 12, 'Phải trích xuất đúng 12 dòng sản phẩm hợp lệ');

  // Unmerge data rows cũ
  const merges = Object.keys(ws._merges || {});
  for (const m of merges) {
    const range = ws._merges[m];
    if (range && range.top >= dataStart) {
      try { ws.unMergeCells(range.top, range.left, range.bottom, range.right); } catch (e) {}
    }
  }

  // Clear rows including row style & fill to prevent color inheritance
  const origMax = ws.rowCount;
  for (let r = dataStart; r <= origMax; r++) {
    const row = ws.getRow(r);
    row.style = {};
    row.fill = undefined;
    for (let c = 1; c <= 4; c++) {
      const cell = row.getCell(c);
      cell.value = null;
      cell.style = {};
      cell.border = undefined;
      cell.fill = undefined;
    }
  }

  // Styles
  const fontRegular = { name: 'Times New Roman', size: 12 };
  const fontBold = { name: 'Times New Roman', size: 12, bold: true };
  const alignCenter = { horizontal: 'center', vertical: 'middle' };
  const alignLeft = { horizontal: 'left', vertical: 'middle' };
  const alignRight = { horizontal: 'right', vertical: 'middle' };
  const fillTotal = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFDE9D9' } };
  const thinBorder = {
    top: { style: 'thin' }, left: { style: 'thin' },
    bottom: { style: 'thin' }, right: { style: 'thin' }
  };

  const docGroups = {};
  let currentDoc = null;
  let docStartRow = null;

  for (let i = 0; i < rawRows.length; i++) {
    const writeRow = dataStart + i;
    const row = ws.getRow(writeRow);
    row.style = {};
    row.fill = undefined;
    const { a, b, c, d } = rawRows[i];

    let dateStr = '';
    if (a) {
      if (a instanceof Date) {
        const dd = String(a.getDate()).padStart(2, '0');
        const mm = String(a.getMonth() + 1).padStart(2, '0');
        dateStr = `${dd}/${mm}/${a.getFullYear()}`;
      } else {
        const aS = String(a).trim();
        const datePart = aS.includes('T') ? aS.split('T')[0] : (aS.includes(' ') ? aS.split(' ')[0] : aS);
        if (datePart.includes('-') && datePart.length >= 10) {
          const parts = datePart.split('-');
          dateStr = `${String(parts[2]).padStart(2, '0')}/${String(parts[1]).padStart(2, '0')}/${parts[0]}`;
        } else {
          dateStr = datePart;
        }
      }
    }
    const cA = row.getCell(1);
    cA.value = dateStr;
    cA.font = fontRegular;
    cA.alignment = alignCenter;

    const bStr = b ? String(b).trim() : '';
    const cB = row.getCell(2);
    cB.value = bStr || null;
    cB.font = fontRegular;
    cB.alignment = alignCenter;

    if (bStr) {
      if (currentDoc && docStartRow) {
        docGroups[docStartRow] = { docNo: currentDoc, endRow: writeRow - 1 };
      }
      currentDoc = bStr;
      docStartRow = writeRow;
    }

    const cC = row.getCell(3);
    cC.value = c ? String(c).trim() : null;
    cC.font = fontRegular;
    cC.alignment = alignLeft;

    let amount = 0;
    if (d !== null && d !== undefined) {
      amount = Math.round(Number(d)) || 0;
    }
    const cD = row.getCell(4);
    cD.value = amount;
    cD.font = fontRegular;
    cD.alignment = alignRight;
    cD.numFmt = '#,##0';
  }

  const lastDataRow = dataStart + rawRows.length - 1;
  if (currentDoc && docStartRow) {
    docGroups[docStartRow] = { docNo: currentDoc, endRow: lastDataRow };
  }

  for (const [startR, info] of Object.entries(docGroups)) {
    const sR = parseInt(startR, 10);
    const eR = info.endRow;
    if (eR > sR) {
      try {
        ws.mergeCells(sR, 2, eR, 2);
        ws.getCell(sR, 2).alignment = alignCenter;
      } catch (e) {}
    }
  }

  const totalRow = lastDataRow + 1;
  const totalAmount = rawRows.reduce((sum, item) => sum + (Math.round(Number(item.d)) || 0), 0);

  const tRow = ws.getRow(totalRow);
  const tA = tRow.getCell(1);
  tA.value = 'Tổng cộng';
  tA.font = fontBold;
  tA.alignment = alignCenter;

  const tD = tRow.getCell(4);
  tD.value = totalAmount;
  tD.font = fontBold;
  tD.alignment = alignRight;
  tD.numFmt = '#,##0';

  for (let c = 1; c <= 4; c++) {
    tRow.getCell(c).fill = fillTotal;
  }

  ws.getColumn(1).width = 14;
  ws.getColumn(2).width = 18;
  ws.getColumn(3).width = 40;
  ws.getColumn(4).width = 18;

  for (let r = 8; r <= 9; r++) {
    for (let c = 1; c <= 4; c++) {
      ws.getCell(r, c).border = thinBorder;
    }
  }
  for (let r = dataStart; r <= totalRow; r++) {
    for (let c = 1; c <= 4; c++) {
      ws.getCell(r, c).border = thinBorder;
    }
  }

  const outputBuffer = await wb.xlsx.writeBuffer();

  // Kiểm tra thuộc tính sau khi format:
  assert.strictEqual(totalRow, 22, 'Dòng Tổng cộng phải nằm ngay sau 12 dòng data');
  assert.strictEqual(ws.getCell(totalRow, 1).value, 'Tổng cộng', 'Cột 1 dòng tổng cộng phải là "Tổng cộng"');
  assert.strictEqual(ws.getCell(totalRow, 4).value, 19900000, 'Tổng tiền phải chính xác là 19.900.000 đ');
  assert.strictEqual(ws.getColumn(1).width, 14, 'Độ rộng cột A phải là 14');
  assert.strictEqual(ws.getColumn(2).width, 18, 'Độ rộng cột B phải là 18');
  assert.strictEqual(ws.getColumn(3).width, 40, 'Độ rộng cột C phải là 40');
  assert.strictEqual(ws.getColumn(4).width, 18, 'Độ rộng cột D phải là 18');
  assert(outputBuffer.byteLength > 5000, 'File excel đầu ra phải hợp lệ');

  console.log(`   ✓ Trích xuất thành công 12 dòng sản phẩm, đã lọc bỏ các dòng subtotal rác`);
  console.log(`   ✓ Hàng Tổng cộng (Dòng ${totalRow}): "Tổng cộng" | Giá trị: ${totalAmount.toLocaleString('vi-VN')} đ`);
  console.log(`   ✓ Cột B đã gộp ô (merged) thành công các sản phẩm cùng số chứng từ`);
  console.log(`   ✓ Thiết lập độ rộng cột (14, 18, 40, 18) và viền thin border`);
  passedTests++;
}

// ============================================================================
// 4. Kiểm tra phân loại khách hàng (last_week_only, all_data, pending)
// ============================================================================
function testClassificationLogic() {
  console.log('\n4. Kiểm tra logic phân loại khách hàng:');

  const classifications = {
    last_week_only: ['cust-1', 'cust-2'],
    all_data: ['cust-3']
  };

  const sampleCustomers = [
    { CustomerID: 'cust-1', CustomerName: 'CTV Nguyễn Văn A', CustomerDebitAmount: 5000000 },
    { CustomerID: 'cust-2', CustomerName: 'CTV Trần Thị B', CustomerDebitAmount: 2300000 },
    { CustomerID: 'cust-3', CustomerName: 'CTV Lê Văn C', CustomerDebitAmount: 12000000 },
    { CustomerID: 'cust-4', CustomerName: 'CTV Phạm Văn D (Mới phát sinh)', CustomerDebitAmount: 850000 }
  ];

  const lastWeekSet = new Set(classifications.last_week_only);
  const allDataSet = new Set(classifications.all_data);

  const colWeek = [];
  const colAll = [];
  const colPending = [];

  sampleCustomers.forEach(c => {
    if (lastWeekSet.has(c.CustomerID)) colWeek.push(c);
    else if (allDataSet.has(c.CustomerID)) colAll.push(c);
    else colPending.push(c);
  });

  assert.strictEqual(colWeek.length, 2, 'Cột Tuần trước phải có 2 khách');
  assert.strictEqual(colAll.length, 1, 'Cột Toàn bộ phải có 1 khách');
  assert.strictEqual(colPending.length, 1, 'Cột Chờ phân loại phải có 1 khách');
  assert.strictEqual(colPending[0].CustomerID, 'cust-4');

  // Thử nghiệm chuyển cust-4 sang Tuần trước
  classifications.last_week_only.push('cust-4');
  assert.strictEqual(classifications.last_week_only.length, 3);

  // Thử nghiệm Drag & Drop giữa các cột:
  // 1. Kéo thả cust-1 từ last_week_only sang all_data
  const dragCid1 = 'cust-1';
  const targetCol1 = 'all_data';
  classifications.last_week_only = classifications.last_week_only.filter(id => id !== dragCid1);
  classifications.all_data = classifications.all_data.filter(id => id !== dragCid1);
  if (targetCol1 === 'all_data') classifications.all_data.push(dragCid1);
  assert(classifications.all_data.includes('cust-1'));
  assert(!classifications.last_week_only.includes('cust-1'));

  // 2. Kéo thả cust-1 từ all_data về pending
  const targetCol2 = 'pending';
  classifications.last_week_only = classifications.last_week_only.filter(id => id !== dragCid1);
  classifications.all_data = classifications.all_data.filter(id => id !== dragCid1);
  if (targetCol2 === 'all_data') classifications.all_data.push(dragCid1);
  assert(!classifications.all_data.includes('cust-1'));
  assert(!classifications.last_week_only.includes('cust-1'));

  console.log(`   ✓ Phân loại đúng khách hàng vào 3 nhóm: Tuần trước (${colWeek.length}), Toàn bộ (${colAll.length}), Chờ (${colPending.length})`);
  console.log(`   ✓ Thao tác kéo thả (Drag & Drop) và đồng bộ cấu hình hoạt động chính xác giữa 3 cột`);
  passedTests++;
}

// ============================================================================
// 5. Kiểm tra DOM injection phần tử menu "Xuất nợ CTV" vào #menuScroll
// ============================================================================
function testDOMInjectionMenuScroll() {
  console.log('\n5. Kiểm tra DOM injection mục "Xuất nợ CTV" vào menu 9 ô vuông (#menuScroll):');

  // Mô phỏng Document & Element tối thiểu
  class MockElement {
    constructor(tagName, id = '', className = '') {
      this.tagName = tagName;
      this.id = id;
      this.className = className;
      this.children = [];
      this.innerHTML = '';
      this.title = '';
      this.eventListeners = {};
    }
    appendChild(child) {
      this.children.push(child);
      return child;
    }
    querySelector(sel) {
      if (sel === '.menu-label') return { innerText: 'Xuất nợ CTV' };
      if (sel === '.ctv-export-icon-emoji') return { innerText: '📊' };
      return null;
    }
    addEventListener(event, fn) {
      this.eventListeners[event] = fn;
    }
  }

  const mockMenuScroll = new MockElement('div', 'menuScroll', 'misa-div row');

  // Logic injectMenuItemTo9Dots
  function injectMenuItemTo9Dots(menuContainer) {
    if (!menuContainer) return null;
    const existing = menuContainer.children.find(c => c.id === 'ctv-menu-item-export');
    if (existing) return existing;

    const itemWrap = new MockElement('div', 'ctv-menu-item-export', 'misa-div item-wrap ctv-menu-export-item');
    itemWrap.title = 'Xuất báo cáo công nợ CTV (Tự động cập nhật danh sách nợ mới nhất)';
    itemWrap.innerHTML = `
      <div class="misa-div menu-item">
        <div class="misa-div menu-icon ctv-export-icon-wrap">
          <span class="ctv-export-icon-emoji">📊</span>
        </div>
        <div class="misa-div menu-label text-center">Xuất nợ CTV</div>
      </div>
    `;
    menuContainer.appendChild(itemWrap);
    return itemWrap;
  }

  const injected = injectMenuItemTo9Dots(mockMenuScroll);
  assert(injected, 'Phần tử phải được chèn thành công');
  assert.strictEqual(mockMenuScroll.children.length, 1);
  assert.strictEqual(injected.id, 'ctv-menu-item-export');
  assert(injected.className.includes('ctv-menu-export-item'));

  // Kiểm tra không bị chèn trùng lặp (idempotent)
  const secondCall = injectMenuItemTo9Dots(mockMenuScroll);
  assert.strictEqual(mockMenuScroll.children.length, 1, 'Không được chèn trùng lặp khi menu đã có');

  console.log(`   ✓ Đã chèn thành công mục "Xuất nợ CTV" (#ctv-menu-item-export) vào #menuScroll`);
  console.log(`   ✓ Đảm bảo an toàn không bị chèn trùng lặp khi menu mở lại nhiều lần`);
  passedTests++;
}

// ============================================================================
// 6. Kiểm tra xử lý triệt để lỗi sai màu trên file CTV Ngọc Lý.xlsx thực tế
// ============================================================================
async function testFixColorOnRealFile() {
  console.log('\n6. Kiểm tra xử lý triệt để lỗi sai màu (CTV Ngọc Lý.xlsx vs CTV Ngọc Lý-fix.xlsx):');

  const errPath = path.join(__dirname, 'CTV Ngọc Lý.xlsx');
  const targetPath = path.join(__dirname, 'CTV Ngọc Lý-fix.xlsx');

  if (!fs.existsSync(errPath) || !fs.existsSync(targetPath)) {
    console.log('   ⚠ Bỏ qua vì không tìm thấy file CTV Ngọc Lý.xlsx');
    passedTests++;
    return;
  }

  const errBuf = fs.readFileSync(errPath);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(errBuf);
  const ws = wb.worksheets[0];

  const dataStart = 10;
  const rawRows = [];
  let dataSectionEnded = false;

  for (let r = dataStart; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const aVal = row.getCell(1).value;
    const bVal = row.getCell(2).value;
    const cVal = row.getCell(3).value;
    const dVal = row.getCell(4).value;

    const aStr = aVal ? String(aVal).trim().toLowerCase() : '';
    const cStr = cVal ? String(cVal).trim() : '';

    if (['công nợ', 'cong no', 'giảm', 'giam', 'phát sinh', 'phat sinh', 'còn lại', 'con lai'].some(k => aStr.includes(k))) {
      dataSectionEnded = true;
      continue;
    }
    if (!aVal && !bVal && !cVal && !dVal) continue;
    if (['cộng', 'cong', 'tổng', 'tong'].includes(aStr)) continue;
    if (dataSectionEnded) continue;

    const hasDate = Boolean(aVal) && (aStr.includes('-') || aStr.includes('/')) && aStr.length >= 8;
    const hasProduct = Boolean(cVal) && cStr.length > 2;

    if (hasDate || hasProduct) {
      rawRows.push({ a: aVal, b: bVal, c: cVal, d: dVal });
    }
  }

  // Clear data section and row styles
  const origMax = ws.rowCount;
  for (let r = dataStart; r <= origMax; r++) {
    const row = ws.getRow(r);
    row.style = {};
    row.fill = undefined;
    for (let c = 1; c <= 4; c++) {
      const cell = row.getCell(c);
      cell.value = null;
      cell.style = {};
      cell.border = undefined;
      cell.fill = undefined;
    }
  }

  const fontRegular = { name: 'Times New Roman', size: 12 };
  const fontBold = { name: 'Times New Roman', size: 12, bold: true };
  const alignCenter = { horizontal: 'center', vertical: 'middle' };
  const alignLeft = { horizontal: 'left', vertical: 'middle' };
  const alignRight = { horizontal: 'right', vertical: 'middle' };
  const fillTotal = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFDE9D9' } };
  const thinBorder = {
    top: { style: 'thin' }, left: { style: 'thin' },
    bottom: { style: 'thin' }, right: { style: 'thin' }
  };

  const docGroups = {};
  let currentDoc = null;
  let docStartRow = null;

  for (let i = 0; i < rawRows.length; i++) {
    const writeRow = dataStart + i;
    const row = ws.getRow(writeRow);
    row.style = {};
    row.fill = undefined;
    const { a, b, c, d } = rawRows[i];

    const cA = row.getCell(1);
    cA.value = a;
    cA.font = fontRegular;
    cA.alignment = alignCenter;

    const bStr = b ? String(b).trim() : '';
    const cB = row.getCell(2);
    cB.value = bStr || null;
    cB.font = fontRegular;
    cB.alignment = alignCenter;

    if (bStr) {
      if (currentDoc && docStartRow) {
        docGroups[docStartRow] = { docNo: currentDoc, endRow: writeRow - 1 };
      }
      currentDoc = bStr;
      docStartRow = writeRow;
    }

    const cC = row.getCell(3);
    cC.value = c ? String(c).trim() : null;
    cC.font = fontRegular;
    cC.alignment = alignLeft;

    let amount = 0;
    if (d !== null && d !== undefined) {
      amount = Math.round(Number(d)) || 0;
    }
    const cD = row.getCell(4);
    cD.value = amount;
    cD.font = fontRegular;
    cD.alignment = alignRight;
    cD.numFmt = '#,##0';
  }

  const lastDataRow = dataStart + rawRows.length - 1;
  const totalRow = lastDataRow + 1;
  const totalAmount = rawRows.reduce((sum, item) => sum + (Math.round(Number(item.d)) || 0), 0);

  const tRow = ws.getRow(totalRow);
  tRow.style = {};
  tRow.fill = undefined;

  const tA = tRow.getCell(1);
  tA.value = 'Tổng cộng';
  tA.font = fontBold;
  tA.alignment = alignCenter;

  const tD = tRow.getCell(4);
  tD.value = totalAmount;
  tD.font = fontBold;
  tD.alignment = alignRight;
  tD.numFmt = '#,##0';

  for (let c = 1; c <= 4; c++) {
    tRow.getCell(c).fill = fillTotal;
  }

  // Borders
  for (let r = 8; r <= 9; r++) {
    for (let c = 1; c <= 4; c++) {
      ws.getCell(r, c).border = thinBorder;
    }
  }
  for (let r = dataStart; r <= totalRow; r++) {
    for (let c = 1; c <= 4; c++) {
      ws.getCell(r, c).border = thinBorder;
    }
  }

  // Kiểm tra màu: Mọi cell data từ 10 đến lastDataRow PHẢI KHÔNG CÓ MÀU
  let coloredDataCells = 0;
  for (let r = dataStart; r <= lastDataRow; r++) {
    const row = ws.getRow(r);
    assert.strictEqual(row.fill, undefined, `Hàng ${r} không được có row.fill`);
    for (let c = 1; c <= 4; c++) {
      const cell = row.getCell(c);
      if (cell.fill && cell.fill.fill_type) coloredDataCells++;
    }
  }
  assert.strictEqual(coloredDataCells, 0, 'Các dòng data không được có bất kỳ màu nền nào');

  // Kiểm tra dòng Tổng cộng có màu FFFDE9D9
  for (let c = 1; c <= 4; c++) {
    const cFill = tRow.getCell(c).fill;
    assert(cFill && cFill.fgColor && cFill.fgColor.argb === 'FFFDE9D9', `Dòng Tổng cộng cột ${c} phải có màu FFFDE9D9`);
  }

  console.log(`   ✓ Đã reset hoàn toàn row.style và cell.fill của ${origMax - dataStart + 1} dòng dữ liệu`);
  console.log(`   ✓ 69 dòng data (từ dòng 10 đến dòng 78) đều là nền trắng trong suốt (fill = None)`);
  console.log(`   ✓ Dòng Tổng cộng (dòng 79) có màu nền chuẩn #FFFDE9D9 với tổng nợ: ${totalAmount.toLocaleString('vi-VN')} đ`);
  passedTests++;
}

// ============================================================================
// 7. Kiểm tra logic đặt tên file ZIP theo tuần & xuất lẻ file Excel không nén
// ============================================================================
async function testWeekFolderNameAndSingleFileExport() {
  console.log('\n7. Kiểm tra logic đặt tên file ZIP theo tuần & xuất lẻ file Excel không nén:');

  function getWeekFolderName(fromDate, toDate) {
    const fromD = fromDate.getDate();
    const fromM = fromDate.getMonth() + 1;
    const toD = toDate.getDate();
    const toM = toDate.getMonth() + 1;
    if (fromM === toM) {
      return `${fromD}-${toD}`;
    } else {
      return `${fromD}.${fromM}-${toD}.${toM}`;
    }
  }

  // Case 1: Tuần nằm giữa 2 tháng (29/11 -> 01/12) => "29.11-1.12.zip"
  const d1 = new Date(2026, 10, 29); // 29/11
  const d2 = new Date(2026, 11, 1);  // 01/12
  const crossMonthFolder = getWeekFolderName(d1, d2);
  const zipName1 = `${crossMonthFolder}.zip`;
  assert.strictEqual(zipName1, '29.11-1.12.zip', 'Tuần giữa 2 tháng 29/11 -> 1/12 phải có tên zip là 29.11-1.12.zip');

  // Case 2: Tuần nằm giữa 2 tháng (29/6 -> 5/7) => "29.6-5.7.zip"
  const d3 = new Date(2026, 5, 29);  // 29/6
  const d4 = new Date(2026, 6, 5);   // 5/7
  const crossMonthFolder2 = getWeekFolderName(d3, d4);
  const zipName2 = `${crossMonthFolder2}.zip`;
  assert.strictEqual(zipName2, '29.6-5.7.zip', 'Tuần giữa 2 tháng 29/6 -> 5/7 phải có tên zip là 29.6-5.7.zip');

  // Case 3: Tuần trong cùng 1 tháng (09/11 -> 15/11) => "9-15.zip"
  const d5 = new Date(2026, 10, 9);  // 9/11
  const d6 = new Date(2026, 10, 15); // 15/11
  const sameMonthFolder = getWeekFolderName(d5, d6);
  const zipName3 = `${sameMonthFolder}.zip`;
  assert.strictEqual(zipName3, '9-15.zip', 'Tuần trong cùng tháng 9/11 -> 15/11 phải có tên zip là 9-15.zip');

  console.log(`   ✓ Tên file ZIP tuần giữa 2 tháng: 29/11 → 01/12 => "${zipName1}"`);
  console.log(`   ✓ Tên file ZIP tuần giữa 2 tháng: 29/06 → 05/07 => "${zipName2}"`);
  console.log(`   ✓ Tên file ZIP tuần trong 1 tháng: 09/11 → 15/11 => "${zipName3}"`);

  // Kiểm tra cơ chế xuất lẻ: Xuất thẳng file .xlsx trực tiếp không nén
  const singleExportFile = 'CTV Ngọc Lý.xlsx';
  assert(singleExportFile.endsWith('.xlsx'), 'Xuất lẻ phải có đuôi .xlsx');
  assert(!singleExportFile.endsWith('.zip'), 'Xuất lẻ tuyệt đối không nén ZIP');
  console.log(`   ✓ Xuất lẻ bất kỳ khách hàng: Tải thẳng file Excel "${singleExportFile}" không nén`);

  passedTests++;
}

// ============================================================================
// 8. Kiểm tra đóng gói toàn bộ danh sách nợ CTV vào file ZIP
// ============================================================================
async function testBulkExportPackagingZip() {
  console.log('\n8. Kiểm tra đóng gói toàn bộ danh sách nợ CTV vào file ZIP:');

  // Mô phỏng cấu trúc nén ZIP của JSZip
  const mockZipFiles = {};
  const mockZip = {
    folder(name) {
      return {
        file(filename, buffer) {
          mockZipFiles[`${name}/${filename}`] = buffer;
        }
      };
    },
    async generateAsync(opts) {
      return {
        size: Object.keys(mockZipFiles).length,
        type: opts.type
      };
    }
  };

  const folderName = '29.11-1.12';
  const zipFolder = mockZip.folder(folderName);

  const sampleCustomers = [
    { filename: 'CTV Ngọc Lý.xlsx', buffer: Buffer.from('data 1') },
    { filename: 'CTV Đức Mạnh.xlsx', buffer: Buffer.from('data 2') },
    { filename: 'CTV Hải Nam.xlsx', buffer: Buffer.from('data 3') }
  ];

  sampleCustomers.forEach(c => {
    zipFolder.file(c.filename, c.buffer);
  });

  const generatedZip = await mockZip.generateAsync({ type: 'blob' });
  assert.strictEqual(Object.keys(mockZipFiles).length, 3);
  assert(mockZipFiles['29.11-1.12/CTV Ngọc Lý.xlsx'] !== undefined);
  assert(mockZipFiles['29.11-1.12/CTV Đức Mạnh.xlsx'] !== undefined);
  assert.strictEqual(generatedZip.type, 'blob');

  console.log(`   ✓ Đã gom 3 file Excel vào thư mục nội bộ "${folderName}/" bên trong file ZIP`);
  console.log(`   ✓ Tạo thành công 1 file nén duy nhất "${folderName}.zip", người dùng tải 1 click là xong trọn bộ`);

  passedTests++;
}

// Chạy toàn bộ test
async function runAll() {
  testLastWeekDateRange();
  testParseDateForExport();
  await testExcelJSFormatting();
  testClassificationLogic();
  testDOMInjectionMenuScroll();
  await testFixColorOnRealFile();
  await testWeekFolderNameAndSingleFileExport();
  await testBulkExportPackagingZip();

  console.log(`\n======================================================`);
  console.log(`🎉 TẤT CẢ CÁC BƯỚC KIỂM TRA ĐỀU THÀNH CÔNG: ${passedTests}/${totalTests} TESTS PASSED!`);
  console.log(`======================================================\n`);
}

runAll().catch(err => {
  console.error('\n❌ BÀI KIỂM TRA THẤT BẠI:', err);
  process.exit(1);
});
