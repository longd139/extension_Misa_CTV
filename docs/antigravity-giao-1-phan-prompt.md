# Prompt triển khai cho Antigravity

Copy toàn bộ khối dưới vào Antigravity, mở workspace `D:\FPT\project\support_cobodenim\toolCalcCTV`.
Đọc plan trong repo thay vì phải dán lại toàn bộ lịch sử trò chuyện.

```text
Bạn triển khai chức năng “Giao 1 phần” vào Chrome extension Manifest V3 hiện có.
Repo: D:\FPT\project\support_cobodenim\toolCalcCTV
Đọc trước: docs/giao-1-phan-plan.md. Đây là đặc tả chính của công việc.
Đọc AGENTS.md áp dụng nếu tồn tại và kiểm tra git status trước khi sửa.

MỤC TIÊU ĐÃ ĐƯỢC SHOP CHỐT
- Thêm toggle nhãn chính xác “Giao 1 phần” ở sidebar, gần Thu tiền (F9).
- Chỉ có một shipper; không thêm chọn shipper, không làm ứng dụng cho shipper.
- Bật rồi thanh toán: khi MISA xác nhận hóa đơn thành công, lưu hồ sơ theo dõi đúng hóa đơn và toàn bộ dòng hàng.
- Shipper báo qua Zalo, nhân viên nhập kết quả khách nhận/cần trả vào extension.
- Nhân viên/sếp xác nhận số lượng thực nhận khi shipper mang hàng về, có thể hôm sau, nhiều đơn một lượt, trả thiếu hoặc nhiều lần.
- Nhập kho MISA vẫn làm thủ công. Extension có bước xác nhận đã nhập kho theo số lượng sau khi hàng thực sự về shop.
- Giữ nguyên tính giá CTV, kiểm tra trùng F4, xem hóa đơn, xuất nợ và luồng thanh toán MISA.

QUYẾT ĐỊNH PHẠM VI
- Làm MVP cục bộ trên một browser profile, ghi rõ chưa đồng bộ máy khác. Chưa có xác nhận shop dùng cùng hay khác máy; không mô tả local storage là hệ thống dùng chung.
- Không tự tích hợp backend/cloud, không yêu cầu credential, không gửi dữ liệu shop ra ngoài.
- Không ghi tồn kho, sửa hóa đơn, thu/hoàn tiền hoặc gửi Zalo.
- Không tạo giao dịch bán hàng thật để kiểm thử. Dùng fixture ẩn thông tin và demo; nếu có browser thực tế, chỉ quan sát luồng được cho phép.
- Không tự commit/push/deploy; bàn giao thay đổi và hướng dẫn reload extension.

TRƯỚC KHI CODE
1. Đọc manifest.json, content/content.js, content/injected.js, content/content.css,
   service-worker.js, popup và các test liên quan.
2. content.js đã có injectCheckButtonOnPOS(), setupScanner(), getAuthCredentials(),
   fetchInvoiceDetails(), fetchFullInvoiceDetail(), menu 9 chấm. Tận dụng nơi phù hợp.
3. injected.js đã wrap fetch/XHR cho CustomerReceipt/getdebit. Bổ sung có kiểm soát,
   không bọc lặp hoặc làm hỏng response, request, this binding hay rejection.
4. Mẫu resp_api_hoa_don.txt có RefDetailID, RefID, SKUCode, InventoryItemID, Quantity.
   Chỉ kiểm tra schema cần thiết; không chép thông tin khách/token từ các file mẫu vào log/test/docs.
5. Viết docs/giao-1-phan-implementation-notes.md ngắn, ghi bằng chứng xác minh API,
   quyết định module/storage, điểm chưa biết và tiến độ các chặng. Đừng chỉ trả lời kế hoạch rồi dừng.

ĐIỀU KIỆN QUAN TRỌNG NHẤT: BẮT ĐÚNG HÓA ĐƠN THÀNH CÔNG
- Không đoán endpoint tạo hóa đơn từ API đọc chi tiết.
- Phải có bằng chứng endpoint/response thành công nghiệp vụ, RefID, tenant/branch
  và cách gắn với đúng draft/tab đang bật toggle. Ghi rõ code/fixture hay thực tế chứng minh điều gì.
- Không dùng click Thu tiền, HTTP 200, DOM trống, toast hoặc hóa đơn mới nhất làm bằng chứng duy nhất.
- Không fuzzy match tên khách/thời gian để tự liên kết.
- Hỗ trợ cả click và F9, retry, request lặp, tab/giỏ khác nhau.
- Tạo pending intent cho đúng draft, lưu snapshot cần thiết trước khi giỏ bị reset;
  quản lý pending bền vững và chống trùng theo companyCode + branchId + RefID.
- Không sửa payload MISA hoặc chặn vô hạn việc thanh toán. Nếu không bảo đảm lưu intent
  trước request thì ghi giới hạn, cảnh báo và có thêm lại từ hóa đơn.
- Nếu MISA thành công nhưng lưu theo dõi lỗi: nói rõ hóa đơn đã thành công, cung cấp
  retry/recovery. Không yêu cầu người dùng thanh toán lần nữa.
- Nếu thiếu mẫu thực tế để xác minh adapter: hoàn thành các phần độc lập và chức năng
  thêm từ hóa đơn, để auto adapter chưa kích hoạt. Báo chính xác cần mẫu nào đã ẩn dữ liệu nhạy cảm;
  tuyệt đối không giả endpoint và không tuyên bố đã hoàn tất tự động nếu chưa kiểm chứng.

DOMAIN VÀ STORAGE
- Làm module riêng cho domain, repository, UI, MISA adapter; chỉ chỉnh IIFE cũ ở các điểm cần tích hợp.
- Không thêm framework/build pipeline không cần thiết.
- Dùng SKU đầy đủ có màu/size và ID dòng RefDetailID; KHÔNG dùng normalizeSkuKey của CTV.
- Không gộp hai dòng chỉ vì cùng SKU. Snapshot gốc được giữ để đối chiếu nếu MISA sửa/hủy đơn.
- Theo dòng: sentQty, acceptedQty, returnExpectedQty, receivedQty, restockedQty.
  unresolved = sent - accepted - returnExpected;
  outstandingReturn = returnExpected - received;
  pendingRestock = received - restocked.
- Mọi số không âm, hữu hạn, nguyên trong phạm vi hàng quần áo;
  accepted + returnExpected <= sent; restocked <= received <= returnExpected.
- Hồ sơ hoàn tất khi mọi dòng đã có kết quả, nhận đủ hàng cần trả, nhập kho đủ phần đã nhận,
  không còn lỗi đối chiếu. Khách nhận hết thì không cần nhập kho.
- Lưu eventId/operationId, revision, actor, thời gian, delta/before-after; sửa sai cần lý do.
- Ghi tập trung tại service worker; chọn giao dịch IndexedDB hoặc cơ chế tương đương đã chứng minh,
  tránh lost update và đảm bảo retry không cộng đôi. Queue RAM đơn thuần không đủ khi worker restart.
- Với batch nhiều đơn, xử lý atomic hoặc hiện rõ thành công/thất bại từng dòng, retry idempotent.
- Không lưu credential. Actor lấy từ MISA nếu có; fallback nhập tên, không giả danh tính đã xác thực.

GIAO DIỆN
- Toggle mặc định tắt ở đơn mới; trạng thái riêng từng draft/tab. Không nhớ bật cho tất cả đơn sau.
- Không che nút kiểm tra trùng, Lưu tạm, Thu tiền, không chặn F4/F9/F10.
- Menu “Giao 1 phần” mở bảng theo dõi, có số hồ sơ chưa hoàn tất.
- Bộ lọc: Chưa báo kết quả / Chờ trả hàng / Chờ nhập kho / Hoàn tất.
  Một hồ sơ có thể ở nhiều bộ lọc đang chờ; không hiển thị tổng đếm gây hiểu nhầm.
- Tìm theo hóa đơn/khách/SKU, lọc ngày và hiển thị tuổi hồ sơ, không tự đặt SLA quá hạn.
- Chi tiết cho nhập kết quả từng dòng và nút Khách nhận toàn bộ có kiểm tra mâu thuẫn.
- Nhận hàng nhiều đơn: nhập thực nhận từng dòng, mặc định 0, xem tóm tắt rồi xác nhận.
- Đã nhận về chưa nhập kho tiếp tục hiện chờ nhập kho. Chỉ xác nhận nhập kho với phần đã nhận.
- Cho thêm hóa đơn quên bật bằng mã/RefID, chọn rõ nếu có nhiều kết quả; không dùng hóa đơn gần nhất.
- Có lịch sử và sửa sai có lý do; không xóa lịch sử hoặc cho số lượng vượt ràng buộc.
- Chú thích ngắn “Dữ liệu trên máy này”; không quảng bá có phân quyền hoặc nhật ký chống sửa.
- Prefix CSS/DOM/message riêng; UI render idempotent, không gây vòng lặp MutationObserver,
  không mount trùng từ iframe. Scope tính năng mới vào hostname POS của shop.
- Validate message source/origin/schema/size và context tenant; escape/textContent cho dữ liệu người dùng.
- Backup JSON đầy đủ lịch sử/schema; restore kiểm tra tenant, revision, dữ liệu và xung đột.
  CSV bảng chờ nếu làm thì chống formula injection. Không thay đổi file Excel của người dùng.

CÁCH TRIỂN KHAI ĐỂ KHÔNG MẤT NGỮ CẢNH
- Chia 4 chặng theo plan: khảo sát → domain/storage/UI → POS adapter → kiểm thử/bàn giao.
- Tự tiếp tục các chặng đã đủ thông tin; không dừng chỉ để xin duyệt mỗi chặng.
- Sau mỗi chặng cập nhật implementation-notes: đã làm, file thay đổi, test, điểm chưa xác minh,
  bước tiếp theo. Giữ ngắn để lượt tiếp theo chỉ cần đọc notes và plan.
- Nếu adapter thực tế bị chặn, tiếp tục làm hết các phần không phụ thuộc; báo giới hạn trung thực.

KIỂM THỬ BẮT BUỘC
- Test import/gọi implementation thật, dùng fixture giả/đã ẩn dữ liệu; không copy implementation vào test.
- Toggle tắt; bật thành công; MISA failure cả HTTP 200 Success false; retry; click lặp; F9;
  duplicate event; nhiều tab/draft; reload; worker restart; save failure và recovery.
- 2 món khách lấy 1; nhận hoàn xong nhưng chưa nhập kho; nhập kho xong mới hoàn tất.
- Dòng 3 món trả nhiều lần; từ chối nhận vượt số; hai size khác nhau; hai dòng cùng SKU.
- Ba hóa đơn trả một lượt có dòng thiếu; batch lưu lỗi một phần/retry không tăng đôi.
- Khách nhận hết, hoàn hết, báo kết quả một phần; sửa sai không phá dữ liệu phụ thuộc.
- Backup roundtrip, backup hỏng, sai tenant, stale revision và conflict nhiều tab.
- Test hiện có thích hợp và kiểm tra hồi quy CTV/F4/xem hóa đơn/xuất nợ.
- Demo thao tác với dữ liệu giả; phân biệt rõ pass mô phỏng và pass trên MISA thực.

BÀN GIAO
- Code, demo, test và README hướng dẫn bật tính năng, cập nhật kết quả, nhận hàng, nhập kho,
  backup/restore, reload extension và giới hạn dữ liệu cục bộ.
- Trả lời ngắn: đã làm gì, file chính, test đã chạy/kết quả, adapter đã xác minh đến đâu,
  cách shop thử mà không tạo đơn thật, phần còn bị chặn (nếu có).
- Không báo “xong toàn bộ” nếu auto capture mới chỉ mô phỏng.

Bắt đầu bằng kiểm tra repo và đọc plan, rồi triển khai.
```

## Prompt tiếp tục nếu Antigravity mở phiên mới

```text
Tiếp tục triển khai “Giao 1 phần” tại D:\FPT\project\support_cobodenim\toolCalcCTV.
Đọc docs/giao-1-phan-plan.md, docs/giao-1-phan-implementation-notes.md (nếu có)
và git diff/status để biết phần đã làm. Giữ nguyên các yêu cầu trong
docs/antigravity-giao-1-phan-prompt.md. Tiếp tục từ bước chưa hoàn thành,
không làm lại phần đã pass nếu không có thay đổi liên quan. Đặc biệt không
giả API thanh toán, không gộp SKU bỏ size, không làm mất dữ liệu hoặc tính năng cũ.
Hoàn thành phần độc lập nếu cần mẫu POS cho auto adapter, và ghi rõ giới hạn.
```
