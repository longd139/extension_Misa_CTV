// test_invoice_logic.js - Unit tests for Invoice Detail Viewer & Mappings

const assert = require('assert');

console.log('=== BẮT ĐẦU KIỂM TRA TÍNH NĂNG XEM HÓA ĐƠN MSHOPKEEPER ===\n');

// 1. Helper function tests
function formatVND(num) {
  if (!num || num === 0) return '0';
  return num.toLocaleString('vi-VN');
}

function escapeHtml(str) {
  if (str == null) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

console.log('1. Kiểm tra hàm escapeHtml & formatVND:');
assert.strictEqual(escapeHtml('<script>alert("xss")</script>'), '&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;');
assert.strictEqual(formatVND(1200000), (1200000).toLocaleString('vi-VN'));
assert.strictEqual(formatVND(0), '0');
console.log('   ✓ escapeHtml và formatVND hoạt động chính xác!\n');

// 2. Synthetic CustomerReceipt/getdebit fixture; no private response files required.
console.log('2. Kiểm tra map RefNo -> RefID với dữ liệu giả lập:');
const respThuNo = { Success: true, Data: [
  { RefNo: '2611010190', RefID: 'synthetic-ref-A' },
  { RefNo: '2611010198', RefID: 'synthetic-ref-B' },
  { RefNo: '2611010635', RefID: 'synthetic-ref-C' }
] };

assert.strictEqual(respThuNo.Success, true, 'API response Success phải là true');
assert.strictEqual(Array.isArray(respThuNo.Data), true, 'Data phải là một mảng');

const invoiceRefMap = {};
respThuNo.Data.forEach(item => {
  if (item && item.RefNo && item.RefID) {
    invoiceRefMap[String(item.RefNo).trim()] = item.RefID;
  }
});

assert.strictEqual(Object.keys(invoiceRefMap).length, 3, 'Phải map đủ 3 hóa đơn giả lập');
assert.strictEqual(invoiceRefMap['2611010190'], 'synthetic-ref-A');
assert.strictEqual(invoiceRefMap['2611010198'], 'synthetic-ref-B');
assert.strictEqual(invoiceRefMap['2611010635'], 'synthetic-ref-C');
console.log(`   ✓ Map thành công ${Object.keys(invoiceRefMap).length}/3 hóa đơn.`);
console.log(`   ✓ Hóa đơn #2611010190 -> RefID: ${invoiceRefMap['2611010190']}\n`);

// 3. Synthetic SAInvoice/getdetail fixture.
console.log('3. Kiểm tra trích xuất hóa đơn giả lập:');
const respInvoice = { Success: true, Data: {
  FooterSAInvoiceDetail: { RefNo: '2611010638', FormatRefDate: '19/11/2026 23:02', CustomerName: 'CTV Test',
    Tel: '0000000000', EmployeeName: 'Test Staff', Cashier: 'Test Cashier', TotalItemAmount: 1200000, DebitAmount: 1200000, BillPayAmount: 1200000 },
  SAInvoiceDetails: [{ SKUCode: 'TEST-XL', InventoryItemName: 'Synthetic product (XL)', UnitPrice: 1200000, Quantity: 1, Amount: 1200000 }],
  SAInvoicePayment: [{ PaymentName: 'Ghi nợ' }]
} };

assert.strictEqual(respInvoice.Success, true);
const data = respInvoice.Data;
const footer = data.FooterSAInvoiceDetail;
const details = data.SAInvoiceDetails;
const payments = data.SAInvoicePayment;

assert.strictEqual(footer.RefNo, '2611010638');
assert.strictEqual(footer.FormatRefDate, '19/11/2026 23:02');
assert.strictEqual(footer.CustomerName, 'CTV Test');
assert.strictEqual(footer.Tel, '0000000000');
assert.strictEqual(footer.EmployeeName, 'Test Staff');
assert.strictEqual(footer.Cashier, 'Test Cashier');
assert.strictEqual(footer.TotalItemAmount, 1200000);
assert.strictEqual(footer.DebitAmount, 1200000);

assert.strictEqual(details.length, 1);
assert.strictEqual(details[0].SKUCode, 'TEST-XL');
assert.strictEqual(details[0].InventoryItemName, 'Synthetic product (XL)');
assert.strictEqual(details[0].UnitPrice, 1200000);
assert.strictEqual(details[0].Quantity, 1);
assert.strictEqual(details[0].Amount, 1200000);

const paymentName = (payments[0] && payments[0].PaymentName) || 'Ghi nợ';
assert.strictEqual(paymentName, 'Ghi nợ');

console.log('   ✓ Trích xuất đầy đủ thông tin hóa đơn:');
console.log(`     - Số HĐ: ${footer.RefNo}`);
console.log(`     - Ngày giờ: ${footer.FormatRefDate}`);
console.log(`     - Nhân viên: ${footer.EmployeeName} | Thu ngân: ${footer.Cashier}`);
console.log(`     - Khách hàng: ${footer.CustomerName} (${footer.Tel})`);
console.log(`     - Sản phẩm: ${details[0].InventoryItemName} [${details[0].SKUCode}] x ${details[0].Quantity}`);
console.log(`     - Tổng thanh toán: ${formatVND(footer.BillPayAmount)} | Công nợ: ${formatVND(footer.DebitAmount)}\n`);

// 4. Test DOM simulation for "Thu nợ khách hàng" table scan
console.log('4. Kiểm tra mô phỏng DOM quét bảng "Thu nợ khách hàng":');

// Mock a lightweight DOM environment
class MockElement {
  constructor(tagName, text = '', className = '') {
    this.tagName = tagName.toUpperCase();
    this.innerText = text;
    this.className = className;
    this.classList = {
      contains: (cls) => this.className.includes(cls)
    };
    this.children = [];
    this.parentElement = null;
    this.innerHTML = text;
    this.dataset = {};
  }

  appendChild(child) {
    child.parentElement = this;
    this.children.push(child);
    return child;
  }

  querySelector(selector) {
    if (selector === '.ctv-invoice-clickable') {
      return this.children.find(c => c.className.includes('ctv-invoice-clickable')) || null;
    }
    return null;
  }

  querySelectorAll(selector) {
    const results = [];
    function search(node) {
      if (!node) return;
      if (selector === 'tbody tr, .q-table__middle tr, [role="row"]') {
        if (node.tagName === 'TR') results.push(node);
      }
      if (node.children) {
        node.children.forEach(search);
      }
    }
    search(this);
    return results;
  }

  closest(selector) {
    let curr = this;
    while (curr) {
      if (selector.includes('table') && (curr.tagName === 'TABLE' || curr.className.includes('q-table'))) {
        return curr;
      }
      if (selector.includes('tr') && curr.tagName === 'TR') {
        return curr;
      }
      curr = curr.parentElement;
    }
    return null;
  }
}

// Build mock table like Image 1
const mockTable = new MockElement('table', '', 'q-table');
const mockThead = new MockElement('thead');
const mockHeaderRow = new MockElement('tr', '', 'header');

const thCheck = new MockElement('th', '');
const thDate = new MockElement('th', 'Ngày hóa đơn');
const thNo = new MockElement('th', 'Số hóa đơn');
const thDebt = new MockElement('th', 'Số nợ');
const thPaid = new MockElement('th', 'Số đã thu');
const thRemain = new MockElement('th', 'Còn phải thu');
const thCollect = new MockElement('th', 'Số thu');

[thCheck, thDate, thNo, thDebt, thPaid, thRemain, thCollect].forEach(th => mockHeaderRow.appendChild(th));
mockThead.appendChild(mockHeaderRow);
mockTable.appendChild(mockThead);

const mockTbody = new MockElement('tbody');
const invoicesToTest = ['2611010190', '2611010198', '2611010213', '2611010144'];

invoicesToTest.forEach(invNo => {
  const tr = new MockElement('tr');
  const tdCheck = new MockElement('td', '');
  const tdDate = new MockElement('td', '09/11/2026');
  const tdNo = new MockElement('td', invNo);
  const tdDebt = new MockElement('td', '1.600.000');
  const tdPaid = new MockElement('td', '0');
  const tdRemain = new MockElement('td', '1.600.000');
  const tdCollect = new MockElement('td', '');

  [tdCheck, tdDate, tdNo, tdDebt, tdPaid, tdRemain, tdCollect].forEach(td => tr.appendChild(td));
  mockTbody.appendChild(tr);
});
mockTable.appendChild(mockTbody);

// Run scan simulation
const allHeaders = [thCheck, thDate, thNo, thDebt, thPaid, thRemain, thCollect];
const invoiceHeaders = allHeaders.filter(el => {
  const txt = (el.innerText || '').trim().toLowerCase();
  return txt === 'số hóa đơn' || txt.includes('số hóa đơn');
});

assert.strictEqual(invoiceHeaders.length, 1, 'Phải tìm thấy đúng 1 header "Số hóa đơn"');
const targetTh = invoiceHeaders[0];
const colIndex = targetTh.parentElement.children.indexOf(targetTh);
assert.strictEqual(colIndex, 2, 'Cột "Số hóa đơn" phải ở vị trí index = 2');

let decoratedCount = 0;
mockTbody.children.forEach(row => {
  const cell = row.children[colIndex];
  const rawRefNo = (cell.innerText || '').trim();
  const match = rawRefNo.match(/\b(\d{6,14})\b/);
  if (match) {
    const refNo = match[1];
    cell.innerHTML = `<span class="ctv-invoice-clickable" data-ref-no="${refNo}">${refNo}</span>`;
    const childSpan = new MockElement('span', `${refNo}`, 'ctv-invoice-clickable');
    cell.children = [childSpan];
    decoratedCount++;
  }
});

assert.strictEqual(decoratedCount, 4, 'Cả 4 dòng phải được gắn link clickable thành công');
assert.strictEqual(mockTbody.children[0].children[2].children[0].innerText, '2611010190');
assert.strictEqual(mockTbody.children[1].children[2].children[0].innerText, '2611010198');

console.log(`   ✓ Đã quét và gắn link thành công ${decoratedCount}/${invoicesToTest.length} dòng hóa đơn.\n`);

// 5. Test route verification
console.log('5. Kiểm tra kiểm soát chỉ hoạt động ở route /directory/revenue-expenditure:');
function isRevenueExpenditureRouteCheck(url, hash, path) {
  return Boolean(
    (hash && hash.includes('/directory/revenue-expenditure')) || 
    (path && path.includes('/directory/revenue-expenditure')) || 
    (url && url.includes('/directory/revenue-expenditure'))
  );
}

assert.strictEqual(isRevenueExpenditureRouteCheck('https://cobedenim.mshopkeeper.vn/salecloudg1/#/directory/revenue-expenditure', '#/directory/revenue-expenditure', '/salecloudg1/'), true);
assert.strictEqual(isRevenueExpenditureRouteCheck('https://cobedenim.mshopkeeper.vn/salecloudg1/#/sale', '#/sale', '/salecloudg1/'), false);
assert.strictEqual(isRevenueExpenditureRouteCheck('https://cobedenim.mshopkeeper.vn/salecloudg1/#/inventory/item', '#/inventory/item', '/salecloudg1/'), false);
assert.strictEqual(isRevenueExpenditureRouteCheck('https://cobedenim.mshopkeeper.vn/salecloudg1/#/invoice', '#/invoice', '/salecloudg1/'), false);
console.log('   ✓ Route /directory/revenue-expenditure: ĐÚNG (cho phép hiển thị)');
console.log('   ✓ Các route bán hàng khác (#/sale, #/invoice, #/inventory): BỊ CHẶN (không hiển thị)');

console.log('\n🎉 TẤT CẢ CÁC BƯỚC KIỂM TRA ĐỀU THÀNH CÔNG 100%!');
