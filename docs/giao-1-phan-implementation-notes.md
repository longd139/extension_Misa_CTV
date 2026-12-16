# Ghi chú triển khai: Giao 1 phần (Implementation Notes)

Ngày: 14/12/2026
Branch: `feature/giao-1-phan`

## 1. Bằng chứng xác minh API & Code hiện có

### Đã xác minh trong source & fixture
- `manifest.json`: MV3, `content/injected.js` (MAIN world, `document_start`), `content/content.js` (isolated world, `all_frames: true`), `service-worker.js`, quyền `storage`, `downloads`.
- `content/content.js`:
  - `getAuthCredentials()` đọc `companyCode` (mặc định `cobedenim`), `token`, `branchId`, `userId`, `userName`, `backend` (`backendg1` hoặc `backendg2`).
  - `injectCheckButtonOnPOS()` chèn nút `KIỂM TRA TRÙNG ĐƠN (F4)` phía trên hàng chứa `Lưu tạm (F10)` và `Thu tiền (F9)`.
  - `fetchInvoiceDetails(refId)` và `fetchFullInvoiceDetail(refId, creds)` gọi `GET /salecloud/{backend}/api/v1/SAInvoice/getdetail?refId={refId}`.
  - `fetchRecentOrdersFromAPI()` gọi `POST /salecloud/{backend}/api/v1/SaInvoice/pagging`.
  - `injectMenuItemTo9Dots()` chèn mục vào `#menuScroll` (menu 9 chấm).
- `content/injected.js`: bọc `window.fetch` và `XMLHttpRequest` cho `CustomerReceipt/getdebit`, gửi `window.postMessage({ type: '__CTV_DEBIT_INVOICES__', ... })`.
- `resp_api_hoa_don.txt` (chỉ kiểm tra schema, không sao chép dữ liệu khách/token):
  - `Data.FooterSAInvoiceDetail` (mảng hoặc object): có `RefID`, `RefNo`, `RefDate`, `BranchID`, `CustomerName`, `CustomerCode`, `CustomerID`, `Tel`, `Cashier`, `EmployeeName`, `TotalQuantity`, `TotalAmount`, `EditVersion`.
  - `Data.SAInvoiceDetails` (mảng dòng hàng): mỗi dòng có `RefDetailID`, `RefID`, `SortOrder`, `SKUCode`, `InventoryItemName`, `InventoryItemID`, `Quantity`, `QuantityReturned`, `UnitPrice`, `TotalAmount`, `UnitName`.

### Điểm chưa xác minh (Chặn auto-capture thực tế)
- **Chưa có bằng chứng API tạo/chốt hóa đơn POS**: Repo và fixture không có request/response của thao tác `Thu tiền (F9)` / tạo hóa đơn thành công trên `cobedenim.mshopkeeper.vn`.
- Chưa xác minh: endpoint tạo hóa đơn, cấu trúc payload thành công nghiệp vụ (ví dụ `Success: true`, `Data.RefID` hay cấu trúc khác), cách gắn `draftId` / tab đang mở với request tạo hóa đơn, và hành vi retry/F9 thực tế.
- **Quyết định**: Không đoán endpoint. Auto-capture adapter được thiết kế sẵn interface + test mô phỏng, nhưng **mặc định chưa kích hoạt (`autoCaptureVerified: false`)** trên POS thật cho đến khi shop cung cấp mẫu HAR/fetch đã ẩn thông tin nhạy cảm. Chức năng **thêm thủ công từ mã hóa đơn / RefID** (dùng `SaInvoice/pagging` + `SAInvoice/getdetail` đã xác minh) hoạt động đầy đủ.

## 2. Quyết định kiến trúc & Storage

- **Tách module riêng** (không dùng build tool, chạy trực tiếp trong MV3 & Node test):
  - `partial-delivery/domain.js`: Quy tắc thuần (tính số lượng, ràng buộc `accepted + returnExpected <= sent`, `restocked <= received <= returnExpected`, trạng thái 4 bộ lọc, không gộp dòng cùng SKU, giữ `RefDetailID` + SKU đầy đủ có màu/size, chống formula injection CSV, validate backup/restore).
  - `partial-delivery/store.js`: Repository IndexedDB (`ctv_partial_delivery_db`) chạy tập trung tại `service-worker.js`. Lưu `records`, `events`, `operations` (chống trùng `operationId`), `pendingIntents` trong cùng transaction IndexedDB để chống lost update, chịu được worker restart và kiểm tra `revision` khi nhiều tab cùng sửa.
  - `partial-delivery/misa-adapter.js`: Quản lý toggle theo `tabId`/`draftKey`, tích hợp POS (nút toggle gần `Thu tiền (F9)`, menu 9 chấm với badge số hồ sơ chưa hoàn tất, tra cứu & thêm hóa đơn qua `SaInvoice/pagging` + `SAInvoice/getdetail`, cầu nối validate origin/source/schema/size từ `injected.js`).
  - `partial-delivery/ui.js` & `partial-delivery/ui.css`: Giao diện bảng theo dõi, chi tiết đơn, nhận hàng nhiều đơn (mặc định 0), xác nhận nhập kho, sửa sai có lý do, lịch sử, backup/restore JSON, xuất CSV, chú thích `"Dữ liệu trên máy này"`.
- **Phạm vi**: Chỉ kích hoạt trên hostname POS (`cobedenim.mshopkeeper.vn`, và `localhost`/demo). Không thay đổi host permissions hay tính năng CTV/F4/xem hóa đơn/xuất nợ cũ.

## 3. Tiến độ các chặng

- [x] Chặng 1: Khảo sát codebase, schema fixture, git branch `feature/giao-1-phan`, lập implementation notes.
- [x] Chặng 2: Triển khai `partial-delivery/domain.js`, `partial-delivery/store.js`, `partial-delivery/ui.js`, `partial-delivery/ui.css`, màn hình demo `demo/giao_1_phan_demo.html`.
- [x] Chặng 3: Tích hợp `partial-delivery/misa-adapter.js`, `content/content.js`, `service-worker.js`, `manifest.json`.
- [x] Chặng 4: Chạy toàn bộ test (`test_partial_delivery.js` 10/10 pass + 4 bộ test hồi quy cũ pass), cập nhật `README.md`.

## 9. Hủy MISA là kết thúc (Terminal Policy, 15/12/2026)

- Hóa đơn có `misaStatus === 'cancelled'` được coi là kết thúc (`cancelledTerminal`), tự động loại khỏi `Đang xử lý`, `Chờ bàn giao`, `Đang giao`, `Chờ trả`, `Chờ nhập kho`, `Hoàn tất` và `menuBadgeCount` (không tính vào `Hoàn tất` giao hàng).
- Áp dụng ngay cho các đơn hủy cũ (`goodsCustody: 'unknown'`, `needsReconciliation: true`, còn số lượng cũ) mà không cần xác nhận lại hay xóa lịch sử/số lượng gốc.
- Bỏ banner cảnh báo hàng đơn hủy, bỏ badge/section xác nhận hàng ở đâu, và chặn mọi thao tác ghi nghiệp vụ vào đơn đã hủy (`Hóa đơn đã hủy, chỉ xem lịch sử.`).

## 8. Bàn giao theo đợt & Thông tin hàng dự kiến hoàn (15/12/2026)

- **Trạng thái bàn giao độc lập (`handoverStatus`)**: Đơn mới mặc định `'waiting'` (`Chờ bàn giao`), chỉ chuyển `'handed_over'` (`Đã bàn giao / Đang giao`) khi nhân viên xác nhận trong đợt bàn giao (`handoverBatch` lưu atomic vào store `handoverBatches`, `DB_VERSION = 2`). Record cũ thiếu trường mặc định `'unknown'` (`Chưa xác định bàn giao`), không tự kéo vào `waiting`.
- **Hoàn tác bàn giao (`undoHandover`)**: Cho phép hoàn tác với lý do từ 1 ký tự khi chưa phát sinh kết quả giao/trả/nhập kho phụ thuộc; giữ nguyên lịch sử batch.
- **Hai ô dự kiến hoàn**: `expectedReturnQty` (`number | null`) và `expectedReturnItemText` (`string | null`) hiển thị khi tick `Giao 1 phần` (xóa về `null` khi bỏ tick). Đây chỉ là ghi chú dự kiến, không làm thay đổi `returnExpectedQty`/`receivedQty`/`restockedQty` hay COD.

## 7. Người nhận tùy chọn, nhận là CTV & Bảng 7 cột (15/12/2026)

- **Người nhận không bắt buộc**: `Domain.normalizeOptionalRecipient` cho phép `recipient: null` hoặc điền một phần; bỏ `*`/required trên form; `isDefaultProvinceOnly` ngăn TP.HCM gợi ý trở thành `fullAddress`. Có nhãn `Thiếu thông tin người nhận` và nút `Bổ sung / Sửa người nhận` (`PD_UPDATE_RECIPIENT`, giữ nguyên COD/số lượng/lịch sử).
- **Checkbox `Người nhận là CTV/người gửi`**: Mặc định bỏ tick, độc lập với `Giao 1 phần`; tick sẽ copy snapshot sender đã xác minh (`addressSource: 'sender_snapshot'`, giữ nguyên địa chỉ text nếu có); chỉnh tay sau khi copy sẽ tự bỏ tick; bỏ tick vẫn giữ giá trị để sửa.
- **Bảng 7 cột & mặc định `Đang xử lý`**: Thứ tự `Số HĐ | CTV (người gửi) | Khách hàng | SĐT | Giá | Trạng thái | Thao tác`. Mở mặc định ở tab `Đang xử lý` (`active_processing`), hỗ trợ cập nhật giao 1 phần ngoại lệ có lý do (`>= 1` ký tự) ngay cả khi `allowPartialDelivery === false`.

## 6. Đơn giản hóa form phí, ẩn người gửi & địa chỉ trước sáp nhập 07/2025 (15/12/2026)

- **Người gửi ẩn**: Bỏ hoàn toàn input/nguồn người gửi trong UI; tự động gọi `customerResolver` theo `Customer/get-list-by-customerid` khi mở form (chặn lưu nếu chưa chọn CTV hoặc thiếu SĐT/địa chỉ).
- **Địa chỉ người nhận cũ** ([address-provider.js](file:///d:/FPT/project/support_cobodenim/toolCalcCTV/partial-delivery/address-provider.js)): Dùng `https://provinces.open-api.vn/api/v1/` qua Service Worker (`PD_FETCH_LEGACY_ADDRESS`, `credentials: 'omit'`, không gửi token MISA). Hỗ trợ tìm không dấu, reset cấp con khi đổi cấp cha, gợi ý TP.HCM (`79`) khi nhập mới, fallback nhập tay khi API lỗi, và giữ chế độ `"Địa chỉ đã lưu"` cho record cũ.
- **Phí ship / COD đơn giản**: Chỉ còn 2 ô `Tiền hàng cần thu hộ (VND)` và `Phí ship (VND)` (`type="text" inputmode="numeric"`), tự định dạng dấu chấm hàng nghìn (`60.000`, `1.000.000`) giữ caret; `totalCod = goodsCod + shippingFee` (`payer = 'recipient'`, `collectionMode = 'add_to_cod'`, `separateShippingFee = 0`). Không migrate COD của record lịch sử cũ.
- **Checkbox & Reset popup**: Thay 2 radio bằng 1 checkbox `[ ] Giao 1 phần` (mặc định `false`). Đóng popup (`Đóng` / overlay / `Escape`) dùng chung `closePopup()` hủy thay đổi chưa lưu và gỡ listener/request cũ, giữ nguyên snapshot đã lưu của draft; bấm `Sửa` mới nạp lại cấu hình đã lưu.

## 5. Nâng cấp Giao SG & Sửa lỗi Auto-Capture (14/12/2026)

- **Lý do tối thiểu 1 ký tự**: `Domain.assertValidReason()` chấp nhận từ 1 ký tự sau trim (`"."`, `"a"`), từ chối rỗng/toàn khoảng trắng cho xác nhận hủy, xác nhận hàng đang ở đâu và sửa sai.
- **Badge menu (`menuBadgeCount`)**: Menu 9 chấm đổi nhãn thành **Giao SG**; huy hiệu đếm hồ sơ chưa xử lý **không bao gồm** hóa đơn đã xác nhận hủy (`cancelled`), đã đóng/lưu trữ hoặc đã hoàn tất; ẩn huy hiệu khi bằng 0. Giữ nguyên `isCompleted` và hiện banner cảnh báo riêng nếu có đơn hủy còn hàng cần đối soát (`cancelledWithPendingGoodsCount`).
- **Button & Form Giao SG**: Thay checkbox `Giao 1 phần` ở sidebar bằng button **Giao SG** mở popup cấu hình (Người gửi: CTV/khách POS / mẫu shop lưu cục bộ / nhập tay; Người nhận nhập riêng; Phí ship & COD với `computeShippingTotals`; lựa chọn rõ `Có giao 1 phần không?`).
- **Sửa lỗi từ `giao-1-phan-auto-capture-review.md`**:
  - `content/injected.js`: hỗ trợ `fetch(new URL(...))` qua `extractUrlString()`.
  - `partial-delivery/misa-adapter.js`: chặn `draftKey === 'default'` mơ hồ khi có nhiều draft đang bật; gắn `shippingConfig` bất biến tại lúc gửi request và lưu vào pending intent; lỗi mạng/HTTP/JSON chuyển sang `MISA_UNCERTAIN_RESULT` (không xóa pending) để đối chiếu/khôi phục sau reload.
- **Điểm chưa xác minh**: `draftRefIdVerified` trên DOM POS thật vẫn là `false`.
- **Nguồn thông tin CTV/Người gửi (`Customer/get-list-by-customerid`)**: Đã nối `content/injected.js` quan sát `GET /salecloud/.../api/v1/Customer/get-list-by-customerid` → `createPosCustomerResolver` (cache theo `companyCode + branchId + customerId`, đối chiếu khớp tên label `search-customer-input .text-weight-bold` đang chọn, xóa sạch trường cũ khi đổi nguồn/thiếu trường, chống race khi đóng/đổi nguồn). Nếu POS chưa phát request `get-list-by-customerid` cho khách đang chọn, fallback an toàn chỉ điền tên và cho nhập tay SĐT/địa chỉ.
- **Sửa lỗi recovery `docs/giao-sg-review.md`**: Giữ `shippingConfig` & `generationId` trong `MISA_SUCCEEDED_AWAITING_DETAIL`; `retryPendingIntent` đọc intent gốc theo `intentId` từ IndexedDB (`PD_GET_INTENT`) và truyền vào `PD_CREATE_TRACKING`.

## 4. Cập nhật bằng chứng `SAInvoice/save-sync` (14/12/2026)

### Đã xác minh từ mẫu thực tế (`save-sync.txt` & `save-sync-response.txt`)
- Endpoint: `POST https://cobedenim.mshopkeeper.vn/salecloud/uploadg1/SAInvoice/save-sync`
- Request body JSON gồm `UploadData` (chuỗi JSON chứa mảng hóa đơn — cần parse 2 lớp JSON), `CompanyCode`, `BranchID`, `ClientID`, `CreatedDate`.
- Mỗi phần tử trong `UploadData` có `RefID`, `BranchID`, `EditMode`, `RefType`, và `SAInvoiceDetails` (chứa `RefDetailID`, `RefID`, `SKUCode`, `InventoryItemID`, `Quantity`, `Color`, `Size`, `SortOrder`).
- Response HTTP 200 JSON thực tế: `{ "Code": 200, "Data": { "RefNo": "<số hóa đơn>" }, "Total": 0, "Success": true, "OtherData": [] }` (KHÔNG có `Data.RefID`).

### Phạm vi năng lực Auto-Capture (`AUTO_CAPTURE_CAPABILITIES`)
- `uploadg1SaveSyncVerified: true` — Đã nối đầy đủ `content/injected.js` (fetch + XHR) → bridge whitelist → `partial-delivery/misa-adapter.js` (request-time context correlation + `SAInvoice/getdetail` retry + verification `RefID`/`BranchID`/`RefNo`) → `partial-delivery/store.js` (IndexedDB atomic + idempotency). Đã qua **test mô phỏng end-to-end** (`test_save_sync_auto_capture.js`), **chưa quan sát trực tiếp trên đơn thật ở POS**.
- `uploadg2Verified: false` — Chưa có mẫu cho `uploadg2`.
- `batchMultiInvoiceVerified: false` — Chưa có quy tắc map nếu `UploadData` có >1 hóa đơn vì response chỉ trả về 1 `Data.RefNo` (hiện fail-closed, không tự gán).
- `draftRefIdVerified: false` — Chưa xác minh selector DOM giỏ/draft trên POS thật để gắn `draft → RefID` trước khi bấm thanh toán; hiện dùng `getActiveDraftKey()` tại thời điểm gửi request và `sessionStorage` theo `draftKey`.
- `cancelRequestObserved: true` — Đã xác minh request hủy trên `POST /salecloud/uploadg1/SAInvoice/save-sync` (`PaymentStatus: 4`, `IsChangePaymentStatus: true`, `FunctionInvoice: 6`, `CancelReson`, không có `SAInvoiceDetails`). Khi thấy request này cho một `RefID` đang theo dõi (không phụ thuộc toggle/giỏ), chuyển sang `cancel_pending_verification` ("Đang xác minh hủy"); không tạo record mới nếu đơn chưa theo dõi.
- `cancelResponseVerified: true` — Đã xác minh response hủy thực tế từ người dùng trên `POST /salecloud/uploadg1/SAInvoice/save-sync`: `{"Code":200,"Data":{},"Total":0,"Success":true,"OtherData":[]}` (không có `RefID`/`RefNo` trong response; lấy `RefID` từ chính request qua `requestId`). Tự động chuyển sang `cancelled` (`source: 'misa_auto_response'`) cho các đơn hủy mới; không bulk-confirm các pending cũ trước khi cập nhật. Vẫn giữ `uploadg2Verified: false`, `batchMultiInvoiceVerified: false`, và chưa có bằng chứng API đọc trạng thái sau hủy.
- **Hai trục độc lập** (`SCHEMA_VERSION = 2`, hỗ trợ khôi phục backup v1/v2): `misaStatus` (`active_unverified` / `active` / `cancel_pending_verification` / `cancelled` / `unknown`) và `goodsCustody` (`unknown` / `not_dispatched_at_shop` / `dispatched`). Record cũ thiếu trường mặc định `active_unverified` + `unknown`, không migrate hàng loạt sang `cancelled`.

## 10. Bỏ tab "Đang xử lý", mặc định "Chờ bàn giao" & chuẩn hóa đơn cũ thiếu `handoverStatus`
- **Bỏ `active_processing`**: Loại bỏ `FILTER_KEYS.ACTIVE_PROCESSING` khỏi `domain.js` và tab `"Đang xử lý"` khỏi `ui.js`. `Domain.normalizeFilterKey` chuẩn hóa mọi filter key cũ (`'active_processing'`, rỗng, không hợp lệ) về `'awaiting_handover'`.
- **Mặc định & tiêu đề**: Mở bảng Giao SG mặc định vào tab **Chờ bàn giao**. Tiêu đề hiển thị `Giao SG — X chờ bàn giao · Y đang giao`. `menuBadgeCount` vẫn đếm tổng đơn còn việc (chưa hủy/hoàn tất/đóng), không bị giảm khi bàn giao cho shipper.
- **Chuẩn hóa `getHandoverStatus(record)` cho đơn cũ**:
  - Có `handedOverAt` hoặc `handoverBatchId` (hoặc `handoverStatus === 'handed_over'`) -> `handed_over` (giữ ở **Đang giao**, không kéo ngược về chờ).
  - Thiếu `handoverStatus` / `'unknown'` và **chưa có** bằng chứng bàn giao lẫn kết quả giao/trả/nhập kho -> chuẩn hóa thành `waiting` (hiển thị **Chờ bàn giao**, vào tab **Chờ bàn giao**, chọn & bàn giao được ngay; đơn đã hủy/hoàn tất vẫn bị loại trừ).
  - Thiếu `handoverStatus` / `'unknown'` nhưng **đã có** kết quả giao/trả/nhập kho thực tế -> giữ `unknown` (không kéo ngược về `waiting`, không bịa `handedOverAt`, giữ nguyên hàng đợi **Chờ trả hàng** / **Chờ nhập kho** / **Hoàn tất**).
- **Chọn và bàn giao tại tab Chờ bàn giao**: Hỗ trợ tick chọn từng đơn hoặc **Chọn tất cả** (chỉ trong danh sách đang hiển thị/lọc), CTA **Bàn giao shipper (N)** đếm đúng số đang chọn, mở màn hình xác nhận theo snapshot tại thời điểm mở, chặn click đôi/retry trùng và hiển thị toast kèm nút **Xem Đang giao**.

## 11. Cập nhật hóa đơn MISA khi khách nhận một phần (Preview, Outbox & Giới hạn)
- **Module chuyên biệt ([misa-edit.js](file:///d:/FPT/project/support_cobodenim/toolCalcCTV/partial-delivery/misa-edit.js))**: Tách biệt hoàn toàn khỏi interceptor tạo mới/hủy. Kiểm tra Support Envelope (1 dòng hàng, `acceptedQty >= 1` và `< SL gốc`, 1 payment Tiền mặt, không giảm giá/VAT/lô/serial/combo/công nợ/trả trước) và từ chối/chỉ dẫn sửa trực tiếp trên MISA nếu ngoài phạm vi.
- **Outbox bền vững (`STORES.MISA_OUTBOX`, `DB_VERSION = 3` trong [store.js](file:///d:/FPT/project/support_cobodenim/toolCalcCTV/partial-delivery/store.js))**: Lưu trạng thái `prepared -> sending -> remote_uncertain / remote_succeeded_pending_verify -> verified / failed` (không lưu token/credential), khóa tuần tự theo `RefID`, hỗ trợ **Kiểm tra kết quả** (đọc lại `getdetail`, không tự resend mù).
- **Bảo toàn nghĩa vụ hàng ([domain.js](file:///d:/FPT/project/support_cobodenim/toolCalcCTV/partial-delivery/domain.js))**: Sau khi xác minh sửa MISA (`applyMisaAmendmentVerified`), `sentQty` gốc vẫn giữ nguyên (`2`), `acceptedQty=1`, `returnExpectedQty=1`, `receivedQty=0`, giữ nguyên COD giao hàng, và `reconcileWithMisaSnapshot` không báo mismatch giả với thay đổi có chủ đích.
- **Interceptor ([misa-adapter.js](file:///d:/FPT/project/support_cobodenim/toolCalcCTV/partial-delivery/misa-adapter.js))**: `EditMode === 2` được bỏ qua (`EDIT_EXISTING_INVOICE`) để không tạo hồ sơ trùng, không reset toggle giỏ khác, và không phân loại nhầm thành hủy.
- **Điều kiện chặn ghi trực tiếp trên POS thật (`liveWriteVerified: false`)**: Cần thêm cặp mẫu `SAInvoice/getdetail` **trước & sau** khi sửa số lượng (2→1) để xác minh quy tắc tính `TotalQuantity`, `BillPayAmount`, `CashAmountFinish`, `RemainAmount`, `CustomerReturnAmount` cũng như tác động thực tế lên tồn kho, công nợ và điểm thưởng trên MISA.

## 12. Trình sửa sản phẩm trực tiếp trên MISA (Inline Editor, Read-Model Normalizer & 1-Click Save)
- **Chuẩn hóa Read Model (`normalizeMisaReadDetail` trong [misa-edit.js](file:///d:/FPT/project/support_cobodenim/toolCalcCTV/partial-delivery/misa-edit.js))**: Đọc thống nhất `FooterSAInvoiceDetail` (dạng array hoặc object hoặc flat top-level), `SAInvoiceDetails` và `SAInvoicePayment` (số ít) / `SAInvoicePayments` (số nhiều), khắc phục triệt để lỗi giả thiếu `RefID`/`EditVersion`/`payment` trên dữ liệu `getdetail` thật.
- **Inline Editor Draft & UI ([ui.js](file:///d:/FPT/project/support_cobodenim/toolCalcCTV/partial-delivery/ui.js))**: Nút **Sửa sản phẩm trên MISA** mở bảng chỉnh sửa trực tiếp (`SKU/tên | Đơn giá | Số lượng | Thành tiền | Xóa`), khu vực **Đã bỏ** có **Hoàn tác**, **Thêm sản phẩm** (khóa an toàn khi chưa quan sát được API danh mục MISA), tổng tiền trước/sau tách riêng với **COD giao hàng**, **Hủy chỉnh sửa**, và một nút ghi duy nhất **Lưu thay đổi lên MISA** (sau khi readback `verified` tự động làm mới bảng/hồ sơ và báo `"Đã lưu lên MISA"`).
- **Capability theo từng thao tác còn thiếu bằng chứng**:
  1. Giảm số lượng (`qtyReduceVerified: false`, `liveWriteVerified: false`): cần cặp `SAInvoice/getdetail` trước & sau khi sửa (2→1) để xác minh `TotalQuantity`, `BillPayAmount`, `CashAmountFinish`, `RemainAmount`, `CustomerReturnAmount`.
  2. Thêm/xóa dòng (`addLineVerified: false`, `deleteLineVerified: false`): cần mẫu `save-sync` & `getdetail` khi thêm mới dòng hoặc xóa dòng trên MISA.
  3. Tìm danh mục sản phẩm (`catalogSearchVerified: false`): cần endpoint + payload tìm kiếm hàng hóa MISA trả về `InventoryItemID`, `UnitID`, `UnitPrice`.

## 13. Cập nhật TỪ MISA (chỉ đọc — thay thế yêu cầu editor ghi MISA)
- **Thay thế hoàn toàn yêu cầu editor/ghi MISA**: Theo đính chính ở `docs/antigravity-refresh-invoice-read-only-prompt.md`, yêu cầu editor ghi sửa hóa đơn trong hai prompt trước (`antigravity-misa-partial-delivery-edit-prompt.md` và `antigravity-inline-misa-invoice-editor-prompt.md`) đã bị **thay thế và không tái triển khai**. Người dùng tự sửa/thêm/xóa sản phẩm trực tiếp trên giao diện MISA.
- **Khóa mọi đường ghi sửa MISA**: `buildEditSaveSyncDto`, `executeAmendment`, `loadEditor`, `saveDraft` đều ném lỗi chặn ghi; dữ liệu outbox cũ (nếu có) chỉ được đọc lại (`checkAndVerifyOutbox`) để đồng bộ local, không bao giờ tự resend.
- **Nút "Cập nhật từ MISA" ([ui.js](file:///d:/FPT/project/support_cobodenim/toolCalcCTV/partial-delivery/ui.js), [misa-edit.js](file:///d:/FPT/project/support_cobodenim/toolCalcCTV/partial-delivery/misa-edit.js), [domain.js](file:///d:/FPT/project/support_cobodenim/toolCalcCTV/partial-delivery/domain.js))**:
  - Ưu tiên `RefID` qua `SAInvoice/getdetail`; nếu thiếu `RefID`, tra `SaInvoice/pagging` theo đúng `RefNo` + `BranchID` (chặn nếu có nhiều kết quả trùng, không tự chọn đơn mới nhất).
  - Hỗ trợ `FooterSAInvoiceDetail` (array/object/flat), `SAInvoicePayment`/`SAInvoicePayments`, nhiều phương thức thanh toán, và thiếu `EditVersion`.
  - **Đơn chưa bàn giao và chưa có kết quả**: cập nhật kế hoạch hàng gửi (`lines`) và `totalAmount`, giữ nguyên `shippingConfig`/`COD`.
  - **Đơn đã bàn giao hoặc đã có kết quả**: giữ nguyên `sentQty` gốc, `handoverBatchId`, kết quả `accepted`/`returnExpected`/`received`/`restocked` và `COD`; lưu `latestMisaSnapshot` riêng (hiển thị card **Hóa đơn MISA hiện tại**, badge **Không còn trên hóa đơn** cho dòng bị xóa trên MISA, badge **Chưa bàn giao bổ sung** cho dòng mới thêm trên MISA, và dòng phụ `Giá HĐ MISA` dưới `COD` ở bảng danh sách).
  - **Đơn đã hủy**: giữ read-only nghiệp vụ, vẫn cho refresh dữ liệu đọc, không làm sống lại.

## 14. Nhận diện hóa đơn đã hủy khi bấm "Cập nhật từ MISA" (`PaymentStatus === 4`)
- **Bằng chứng thực tế (`SAInvoice/getdetail` trên `backendg1`)**: Hóa đơn đã hủy trả về `FooterSAInvoiceDetail` có `PaymentStatus = 4`, ngay cả khi `CanceledSaveBill = false`, `FailedOrReturnBill = false`, `WaitingOrDeliveryBill = false` và `SAInvoiceDetails` vẫn còn các dòng hàng.
- **Mapping trạng thái (`extractMisaReadStatus` trong [domain.js](file:///d:/FPT/project/support_cobodenim/toolCalcCTV/partial-delivery/domain.js))**: Chỉ đánh dấu `isMisaCancelled = true` khi `PaymentStatus === 4` trên dữ liệu đọc `SAInvoice/getdetail` đã xác minh danh tính (`RefID`/`BranchID`). Lỗi mạng/401/403/JSON lỗi/`not_found`/thiếu `PaymentStatus` tuyệt đối không tự suy hủy.
- **Ưu tiên nhánh hủy (`applyMisaRefreshSnapshot`)**: Chạy trước mọi kiểm tra chênh lệch dòng hàng, `sentQty`, handover hoặc `completed`; chuyển `misaStatus = 'cancelled'` với `cancelConfirmedSource = 'misa_read_refresh'`, phát event `CANCEL_CONFIRMED` trong cùng transaction, giữ nguyên lịch sử/số lượng/batch gốc, loại khỏi các tab xử lý & `menuBadgeCount`, và tự làm mới giao diện + huy hiệu ngay lập tức.

## 15. Thêm hóa đơn vào Giao SG — Danh sách theo ngày (`SaInvoice/pagging`)
- **Date helpers & API đọc (`misa-adapter.js`)**: `getVietnamDateString`, `shiftVietnamDateString`, `buildMisaDateRange` (`+07:00`, `00:00:00` → `23:59:59`, không dùng `Z` cắt sai ngày), và `fetchInvoicesByDate` gọi `POST /salecloud/backendg1/api/v1/SaInvoice/pagging` (`StorePagging: 2`, `page`, `Limit: 100`, `PaggingDatas` đúng schema mẫu `paging.txt`, dedup `RefID`, hỗ trợ `AbortController`).
- **UI & Chống race (`ui.js`)**: Đổi tiêu đề thành **Thêm hóa đơn vào Giao SG**, mặc định mở **Hôm nay** (`Asia/Ho_Chi_Minh`), hỗ trợ `[Hôm nay]`, `[Hôm qua]`, `[input date]`, `[Tải lại]`, phân trang **Tải thêm** khi `items.length < total`, giữ độc lập ô **Tìm theo mã trên MISA** (tìm ngoài ngày đang xem), đánh dấu **Đã thêm** / **Đã hủy**, không gán `TotalAmount` là `COD` giao hàng, mặc định đưa vào **Chờ bàn giao**.

## 16. Bỏ bước nhập kho, tab "Tổng đơn giao" & tên sản phẩm trước SKU
- **Bỏ bước nhập kho ([domain.js](file:///d:/FPT/project/support_cobodenim/toolCalcCTV/partial-delivery/domain.js), [ui.js](file:///d:/FPT/project/support_cobodenim/toolCalcCTV/partial-delivery/ui.js))**: `computeRecordSummary.isCompleted` chỉ cần `!isCancelled && !hasUnresolved && !hasAwaitingReturn` (không yêu cầu `restockedQty === receivedQty`). Dữ liệu/history `restockedQty` cũ vẫn được giữ nguyên để đọc/backup, không bị xóa.
- **Tab "Tổng đơn giao" (`computeDeliverySummary`)**: Bảng 3 cột `Ngày giao | Tổng số đơn | Tổng tiền`, nhóm theo `handedOverAt` (`Asia/Ho_Chi_Minh`), dedup theo `recordKey`, ưu tiên `handoverCodSnapshot` lúc bàn giao (fallback `shippingConfig.totalCod` có ghi chú rõ, thiếu COD báo số đơn thiếu chứ không giả `0` hay lấy `TotalAmount` MISA), loại trừ đơn đã hủy.
- **Hiển thị sản phẩm**: Tên sản phẩm in đậm dòng trên, SKU đầy đủ (không cắt size/màu) màu phụ dòng dưới; fallback SKU nếu thiếu tên.

## 17. Bấm Số HĐ xem chi tiết sản phẩm & cột Khách hàng trong Thêm từ hóa đơn
- **Context `giao_sg_invoice_lookup` ([content.js](file:///d:/FPT/project/support_cobodenim/toolCalcCTV/content/content.js))**: `showInvoiceDetailModal(data, { context })` hỗ trợ mở ngoài `/directory/revenue-expenditure` chỉ khi truyền context explicit `'giao_sg_invoice_lookup'`; giữ nguyên `isRevenueExpenditureRoute()` cho trang Thu/Chi cũ; `Escape` dùng capture + `stopPropagation` để chỉ đóng popup chi tiết mà không đóng bảng Giao SG cha.
- **Metadata queue & shared cache (`createInvoiceDetailMetadataLoader` trong [misa-adapter.js](file:///d:/FPT/project/support_cobodenim/toolCalcCTV/partial-delivery/misa-adapter.js))**: Cache theo `company::branch::RefID` (TTL 60s), dedup promise giữa queue bảng (tối đa 4 request đồng thời) và click xem chi tiết, hủy/vô hiệu hóa khi đổi ngày/chi nhánh/đóng view.
- **Bảng 6 cột ([ui.js](file:///d:/FPT/project/support_cobodenim/toolCalcCTV/partial-delivery/ui.js))**: `Số HĐ | Thời gian | Khách hàng | Giá hóa đơn | Trạng thái MISA | Thao tác` (`colspan=6`). Phân biệt `Đang tải…`, `Khách lẻ` (response hợp lệ nhưng tên trống) và `Chưa tải được` (lỗi mạng/API); không lấy thu ngân làm khách hàng.

## 18. Đóng ca giao trước khi bàn giao ca mới (`v1.0.7`)
- **Nghiệp vụ ca giao**: Mỗi `handoverBatch` mang trạng thái `open` / `completed` / `voided`. Hoàn thành ca chỉ yêu cầu báo đủ kết quả giao (`hasUnresolved === false`) cho các đơn còn hiệu lực (không gồm đơn đã hủy, không bắt nhận hoàn/nhập kho hàng trả).
- **Guard trong transaction ([store.js](file:///d:/FPT/project/support_cobodenim/toolCalcCTV/partial-delivery/store.js))**: `handoverBatch` kiểm tra idempotent `operationId` trước, sau đó đánh giá `Domain.evaluateDeliveryShiftState` trong cùng `readwrite` transaction; chặn với mã `PREVIOUS_DELIVERY_SHIFT_OPEN` nếu còn ca mở hoặc đơn `handed_over` thiếu batch chưa báo KQ.
- **Đóng ca ([ui.js](file:///d:/FPT/project/support_cobodenim/toolCalcCTV/partial-delivery/ui.js), `PD_CLOSE_DELIVERY_SHIFT`)**: Tab **Đang giao** luôn hiển thị card ca mở (kể cả khi `in_delivery` về 0) với link mở Chi tiết từng đơn thiếu KQ và nút **Xác nhận hoàn thành ca**. Backup/restore giữ nguyên `handoverBatches` và snapshot COD lúc bàn giao.

## 19. Đổi hàng sau giao & cập nhật sản phẩm từ MISA (`v1.0.8`)
- **Đọc MISA không cache (`cache: 'no-store'`)**: Hoạt động ở mọi trạng thái (`waiting`, `handed_over`, đã có kết quả, `completed`, `cancelled`), không tự động mở lại ca đã đóng hoặc sửa COD/snapshot bàn giao.
- **Hiển thị ưu tiên & Diff theo `RefDetailID` ([ui.js](file:///d:/FPT/project/support_cobodenim/toolCalcCTV/partial-delivery/ui.js), [domain.js](file:///d:/FPT/project/support_cobodenim/toolCalcCTV/partial-delivery/domain.js))**: Đưa **Sản phẩm hiện tại trên MISA** lên trên bảng **Hàng đã bàn giao shipper / Đối soát**, hiển thị diff thêm/bỏ/đổi SL và nút tùy chọn **Ghi nhận shop tự xử lý đổi hàng** (`PD_MARK_SHOP_EXCHANGE`).
