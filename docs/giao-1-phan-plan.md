# Kế hoạch: Giao 1 phần

Ngày: 14/12/2026. Phạm vi: extension hiện tại tại `D:\FPT\project\support_cobodenim\toolCalcCTV`.
Tài liệu thiết kế và giao việc; chưa phải chức năng đã triển khai.

## 1. Yêu cầu đã chốt

- POS: https://cobedenim.mshopkeeper.vn/.
- Nhãn công tắc chính xác: **Giao 1 phần**. Đặt trong sidebar thanh toán, gần nút Thu tiền (F9), không che nút kiểm tra trùng đơn hiện có.
- Shop chỉ có một shipper, không có trường chọn shipper, không có ứng dụng cho shipper.
- Nhân viên bật công tắc trước khi thanh toán. Thanh toán trên MISA vẫn diễn ra bình thường.
- Shipper báo kết quả qua Zalo; nhân viên cập nhật thủ công trong extension.
- Nhân viên hoặc sếp nhận lại hàng. Shipper có thể trả hàng hôm sau, nhiều đơn một lượt, thiếu một số món hoặc trả nhiều lần.
- Shop nhập kho lại bằng tay trên MISA. Extension chỉ ghi nhận việc này, không tự sửa hóa đơn, thu tiền, hoàn tiền hoặc tồn kho MISA.
- Không thay đổi các chức năng CTV, kiểm tra trùng đơn, xem hóa đơn, xuất công nợ hiện có.

## 2. Giả định và điểm cần xác minh

- Chưa biết sếp và nhân viên dùng cùng máy/browser profile hay khác máy. MVP lưu cục bộ trên một browser profile; không có đồng bộ nhiều máy. Phải hiển thị rõ giới hạn này trong hướng dẫn và màn hình quản lý.
- Tên người thao tác lấy từ phiên MISA nếu đọc được; nếu không thì yêu cầu nhập tên khi xác nhận. Đây là ghi nhận để đối soát, không phải xác thực danh tính độc lập.
- Dữ liệu và lịch sử cục bộ có thể bị sửa/xóa bởi người có quyền trên máy. Không quảng bá như bằng chứng chống chỉnh sửa. Nếu cần nhiều máy/quyền thực sự, bổ sung backend, đăng nhập và lịch sử phía server ở giai đoạn sau.
- Nút bật có nghĩa là đưa đơn vào theo dõi, không khẳng định khách đã từ chối món nào và cũng không chứng minh shipper đã nhận hàng. Thời gian ban đầu là thời gian tạo theo dõi; không đặt tên thành thời gian bàn giao thực tế.
- Nếu cần theo dõi giờ bàn giao thực tế, bổ sung thao tác xác nhận bàn giao riêng sau MVP.
- Chưa xác minh endpoint tạo hóa đơn hay payload thành công của POS đang chạy. Không được đoán từ tên endpoint đọc hóa đơn.

## 3. Cơ sở từ code hiện tại

- `manifest.json`: MV3, service worker, script MAIN world và content script isolated world; quyền storage/downloads.
- `content/content.js`: IIFE lớn, đã có `injectCheckButtonOnPOS()`, `setupScanner()`, `getAuthCredentials()`, `fetchInvoiceDetails()`, `fetchFullInvoiceDetail()` và menu 9 chấm.
- `content/injected.js`: đã bọc fetch/XHR để đọc phản hồi `CustomerReceipt/getdebit`. Chưa có cơ chế bắt tạo hóa đơn thành công.
- `service-worker.js`: khởi tạo storage và tải file; có thể thêm xử lý dữ liệu theo dõi nhưng giữ nguyên hành vi đang có.
- `resp_api_hoa_don.txt`: mẫu đọc chi tiết gồm `FooterSAInvoiceDetail` và `SAInvoiceDetails`; dòng hàng có `RefDetailID`, `RefID`, `SKUCode`, `InventoryItemID`, `Quantity`.
- `normalizeSkuKey()` bỏ size để tính giá CTV. Tuyệt đối không dùng làm định danh hàng hoàn.
- Các file request/response có thể chứa dữ liệu khách và thông tin phiên. Chỉ đọc phần cần thiết, không chép vào fixture, prompt, log hoặc tài liệu công khai.

## 4. Trải nghiệm thao tác

### 4.1. Lúc lên đơn

1. Hiện công tắc `Giao 1 phần`, mặc định tắt cho đơn mới.
2. Khi bật, chú thích ngắn: `Theo dõi hàng khách nhận và hàng cần trả về`.
3. Người dùng bấm Thu tiền hoặc F9 theo luồng POS hiện có.
4. Extension lưu nháp theo đúng giỏ hàng/tab, nhận tín hiệu tạo hóa đơn thực sự thành công, rồi gắn mã hóa đơn/RefID và lưu hồ sơ theo dõi.
5. Thành công: thông báo `Đã thêm hóa đơn ... vào theo dõi Giao 1 phần`.
6. Thất bại của MISA: không tạo hồ sơ chính thức, giữ nháp/công tắc để thử lại.
7. MISA thành công nhưng lưu theo dõi lỗi: báo rõ `Hóa đơn đã thành công, chưa lưu được theo dõi`, cho thử lưu lại hoặc khôi phục từ hóa đơn. Không bấm thanh toán lại.
8. Sau khi lưu hồ sơ thành công, tắt công tắc cho đơn mới. Đơn đang xử lý không bị nhầm với đơn tiếp theo.

### 4.2. Quản lý

- Điểm mở trong menu MISA: `Giao 1 phần`, có huy hiệu số hồ sơ chưa hoàn tất. Có lối mở từ extension nếu phù hợp.
- Các nhóm: `Chưa báo kết quả`, `Chờ trả hàng`, `Chờ nhập kho`, `Hoàn tất`.
- Một hồ sơ có thể vừa chờ trả hàng vừa chờ nhập kho; các nhóm là bộ lọc, số lượng có thể giao nhau. Hiển thị rõ số đơn và số món, không cộng các bộ lọc thành tổng đơn.
- Tìm theo mã hóa đơn, tên khách, SKU; lọc ngày tạo và tuổi hồ sơ. Không tự gán quá hạn theo một SLA chưa được shop chốt.
- Chi tiết: hóa đơn, thời gian tạo, khách nếu có, tên hàng, SKU đầy đủ, số lượng gốc, khách nhận, chờ kết quả, cần trả, đã về, còn thiếu, đã nhập kho, lịch sử.
- Nút `Khách nhận toàn bộ` là thao tác có chủ đích, chỉ cho áp dụng nếu không mâu thuẫn với hàng đã nhận về/đã nhập kho.
- Thêm hóa đơn cũ bằng mã/RefID cho trường hợp quên bật. Nếu tra cứu mơ hồ, phải chọn đúng hóa đơn trước khi lưu; không lấy đơn gần nhất.

### 4.3. Nhận hàng nhiều đơn

1. Mở `Chờ trả hàng`, chọn các dòng hàng thuộc một hoặc nhiều hóa đơn.
2. Nhập số lượng thực nhận cho từng dòng, mặc định 0, không mặc định đã nhận hết.
3. Xem tóm tắt số hóa đơn/số món trước khi xác nhận; ghi người nhận và thời gian.
4. Phần thiếu tiếp tục chờ, phần đã nhận chuyển thành chờ nhập kho.
5. Nếu lưu được một phần của thao tác nhiều đơn, phải chỉ rõ dòng nào thành công/thất bại; retry cùng operation ID không cộng thêm số lượng lần hai.

### 4.4. Xác nhận nhập kho và sửa sai

- Sau khi xử lý thủ công trên MISA, ghi số lượng đã nhập kho cho những món đã nhận. Có thể ghi số chứng từ/ghi chú nếu có.
- Không coi thông báo trên Zalo hoặc trường `QuantityReturned` của MISA là bằng chứng shop đã nhận hàng vật lý.
- Sửa sai bằng sự kiện điều chỉnh có lý do, lưu giá trị trước/sau. Không xóa lịch sử cũ, không chỉnh làm số lượng âm hoặc nhỏ hơn phần đã xử lý phụ thuộc.
- Nếu MISA đổi/hủy hóa đơn sau khi theo dõi: cảnh báo cần kiểm tra khi tải lại chi tiết, không ghi đè snapshot và lịch sử một cách im lặng.

## 5. Quy tắc số lượng và trạng thái

Theo từng dòng gốc, giữ các tổng lũy kế:

- `sentQty`: số lượng gốc được đưa vào theo dõi.
- `acceptedQty`: số khách đã nhận.
- `returnExpectedQty`: số được báo cần mang về.
- `receivedQty`: số shop đã thực nhận.
- `restockedQty`: số đã xác nhận nhập lại kho MISA.
- `unresolvedQty = sentQty - acceptedQty - returnExpectedQty`.
- `outstandingReturnQty = returnExpectedQty - receivedQty`.
- `pendingRestockQty = receivedQty - restockedQty`.

Ràng buộc: số hữu hạn, không âm; `acceptedQty + returnExpectedQty <= sentQty`; `restockedQty <= receivedQty <= returnExpectedQty`. Với hàng quần áo trong phạm vi MVP, số lượng là số nguyên; nếu gặp đơn vị lẻ thì cảnh báo chưa hỗ trợ, không làm tròn.

Hoàn tất khi mọi dòng đều có `unresolvedQty = 0`, `outstandingReturnQty = 0`, `pendingRestockQty = 0` và không có lỗi cần đối chiếu. Khách nhận hết không cần bước nhập kho. Không dùng một boolean `returned` cho cả đơn.

## 6. Dữ liệu và kiến trúc đề xuất

- Module riêng: `partial-delivery/domain.js` (quy tắc thuần), `store.js` hoặc repository tại service worker, `ui.js`/`ui.css`, `misa-adapter.js` (tích hợp POS). Tên file có thể điều chỉnh theo repo; không thêm framework/build tool nếu không cần.
- Record key: `companyCode + branchId + RefID`; số hóa đơn để hiển thị/tìm kiếm, không làm khóa duy nhất.
- Dòng hàng dùng `RefDetailID`; cùng SKU vẫn có thể là hai dòng khác nhau. Nếu thiếu định danh dòng, giữ snapshot/index ổn định và đánh dấu cần đối chiếu; không gộp mất dòng.
- Snapshot hóa đơn tối thiểu + version schema + revision + event history. Không lưu token/cookie/header xác thực.
- Sự kiện tối thiểu: tạo theo dõi, báo kết quả, nhận hàng, nhập kho, điều chỉnh; mỗi sự kiện có eventId/operationId, actor, timestamp, lý do nếu sửa sai, dữ liệu thay đổi.
- Chọn một nguồn ghi duy nhất tại service worker. Kiểm tra revision và operationId để chống mất dữ liệu khi nhiều tab hoặc click lặp. Queue trong RAM không đủ để bảo đảm sau khi service worker bị dừng; dùng giao dịch IndexedDB hoặc phương án storage có phục hồi được, ghi rõ giới hạn.
- Nếu dùng IndexedDB, ghi record + event + operationId trong cùng transaction; export/import luôn qua repository, không truy cập DB trực tiếp từ UI.
- Snapshot giỏ và cờ bật gắn với tab/giỏ cụ thể. Không để một cờ global áp dụng sang tab/đơn khác.
- Pending intent được lưu trước khi gửi thanh toán nếu đã xác minh được hook phù hợp. Không sửa payload hoặc chặn vô hạn luồng thanh toán. Nếu không bảo đảm lưu nháp kịp, hiển thị giới hạn và giữ luồng thêm lại từ hóa đơn.
- Dùng HTML escaping hoặc textContent cho dữ liệu khách/ghi chú; giới hạn message shape/size/source/origin và tenant ở cầu nối MAIN → isolated. Chỉ chuyển các trường tối thiểu, không chuyển nguyên request/response hay credential.
- Scope tính năng mới vào đúng hostname POS. Không đổi toàn bộ host permission của extension cũ nếu chưa đánh giá ảnh hưởng.

## 7. Xác minh thanh toán — điều kiện bắt buộc

1. Kiểm tra fixture và code hiện có để tìm bằng chứng; mẫu getdetail không chứng minh được API tạo hóa đơn.
2. Quan sát luồng thật bằng trình duyệt đã đăng nhập nếu có quyền truy cập; không yêu cầu mật khẩu/token, không tạo hóa đơn thật chỉ để test.
3. Xác định request tạo/chốt hóa đơn, điều kiện thành công nghiệp vụ, RefID, branch, draft/cart correlation; xác minh cả click và F9.
4. HTTP 200, giỏ trống, popup đóng, toast hoặc click Thu tiền riêng lẻ không đủ để coi đã tạo hóa đơn thành công.
5. Response không đủ chi tiết thì đọc lại bằng API getdetail đã có; xác minh tenant/branch/RefID trước khi lưu.
6. Không dùng ghép khách + thời gian, hoặc hóa đơn mới nhất, để tự gắn đơn.
7. Nếu chưa đủ bằng chứng: vẫn hoàn thành module, UI, storage, kiểm thử và thêm thủ công từ hóa đơn; để adapter tự động ở trạng thái chưa xác minh và báo rõ phần cần mẫu đã ẩn thông tin nhạy cảm. Không tuyên bố auto capture đã hoạt động.

## 8. Sao lưu

- Xuất JSON đầy đủ version, records, event history; nhập phục hồi có kiểm tra schema, tenant, số lượng và xung đột revision.
- Không tự ghi đè dữ liệu mới bằng backup cũ; cho xem xung đột. Không xuất thông tin xác thực.
- Có thể xuất CSV bảng đang chờ để đối soát; chống formula injection cho ô text bắt đầu bằng =, +, -, @. JSON là bản sao lưu đầy đủ, CSV không thay thế backup.
- Xóa profile/gỡ extension có thể mất dữ liệu; hướng dẫn sao lưu rõ ràng. Không dùng chrome.storage.sync như một cơ sở dữ liệu nhiều máy.

## 9. Chặng triển khai và nghiệm thu

### Chặng 1 — Khảo sát và hợp đồng dữ liệu

Đọc code, kiểm tra trạng thái git, xác minh tích hợp, lập implementation-notes ngắn. Ghi rõ phần đã thấy trong source/fixture và phần chưa kiểm chứng trên POS. Không đụng file Excel, request/response và dữ liệu người dùng không liên quan.

### Chặng 2 — Domain, persistence, giao diện

Làm module, giao dịch ghi, lịch sử, nhận trả nhiều đơn, nhập kho, backup, màn hình demo dữ liệu giả. Test gọi module thật, không copy công thức vào test.

### Chặng 3 — Tích hợp POS

Chèn toggle, bind theo giỏ/tab, adapter thanh toán đã xác minh, getdetail, idempotency, pending recovery, thêm từ hóa đơn, menu và thông báo lỗi. Không làm chậm/mất phím tắt hoặc thao tác của MISA.

### Chặng 4 — Kiểm thử và bàn giao

- Toggle tắt: đơn thường không bị thêm vào danh sách.
- Bật, thanh toán thành công: đúng một record với đúng RefID/dòng hàng, kể cả request lặp và bấm F9.
- Thanh toán lỗi/HTTP 200 nhưng Success false: không tạo hồ sơ chính thức; thử lại thành công không mất intent.
- Chuyển giỏ/tab, click lặp, reload, frame lồng, service worker restart: không tạo nhầm/trùng, không mất cập nhật đã commit.
- Đơn 2 món: khách nhận 1; còn 1 chờ trả; nhận về nhưng chưa nhập kho vẫn chưa hoàn tất.
- Dòng số lượng 3: nhận trả 1 rồi 2; không được nhận 4.
- Hai size khác nhau và hai dòng cùng SKU: không gộp nhầm.
- Ba hóa đơn trả cùng lượt, có dòng thiếu: giữ đúng phần thiếu; retry không cộng trùng.
- Khách nhận tất cả, từ chối tất cả, chưa báo một phần kết quả: trạng thái đúng.
- Điều chỉnh có lý do, không phá ràng buộc với dữ liệu nhận/nhập kho trước đó.
- Hết phiên, getdetail lỗi, DB lỗi/quota, backup hỏng, conflict nhiều tab: có thông báo và cách phục hồi; không bắt thanh toán lại.
- Reload còn dữ liệu; export/import roundtrip giữ lịch sử; sai tenant hoặc backup cũ không âm thầm ghi đè.
- Chạy test hiện có phù hợp; xác minh tính giá CTV, F4, xem hóa đơn, xuất nợ vẫn hoạt động. Ghi rõ kiểm tra mô phỏng và kiểm tra trực tiếp; không đồng nhất hai loại.

## 10. Phạm vi ngoài MVP

Đồng bộ nhiều máy, tài khoản/phân quyền độc lập, nhật ký chống sửa phía server, đọc Zalo tự động, ứng dụng shipper, ghi tồn kho/hoàn tiền MISA, ảnh/video làm bằng chứng và thông báo theo lịch. Chỉ bổ sung sau khi có nhu cầu rõ ràng.
