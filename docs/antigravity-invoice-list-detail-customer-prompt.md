# Prompt: bấm số hóa đơn xem sản phẩm và cột Khách hàng

```text
Sửa extension tại D:\FPT\project\support_cobodenim\toolCalcCTV.
Đọc AGENTS.md nếu có, git status/diff, implementation-notes và code thật trước khi sửa.
Không ghi đè thay đổi người dùng, không tự commit/push, không gọi API ghi MISA để test.

YÊU CẦU
Trong danh sách theo ngày của “Thêm từ hóa đơn”:
1. Bấm Số HĐ để xem chi tiết sản phẩm, tận dụng chức năng xem hóa đơn hiện có.
2. Thêm cột Khách hàng để biết hóa đơn của ai, không nhầm với thu ngân.
Giữ Hôm nay/Hôm qua/chọn ngày/tải lại/tải thêm và Thêm vào Giao SG như hiện có.

A. BẤM SỐ HĐ
- Render số HĐ thành button/link có style dễ nhận biết, dùng RefID và tenant/branch của chính dòng.
  Enter/Space thao tác được, có loading/chống click lặp và xử lý lỗi/Thử lại.
- Bấm chỉ ĐỌC hóa đơn, không tự thêm Giao SG, không sửa/hủy MISA hoặc chuyển giỏ POS.
- Đọc getdetail qua adapter hiện có, verify RefID/RefNo/branch/schema; không lấy hóa đơn mới nhất.
- Popup chi tiết: số HĐ/ngày/khách hàng/thu ngân, sản phẩm đầy đủ tên-size-màu, SKU,
  số lượng, đơn giá, thành tiền, tổng hóa đơn. Tên sản phẩm đậm trên, SKU nhỏ dưới như yêu cầu trước.
- Giữ labels giá HĐ/payment đúng nghĩa, không trình bày tổng hóa đơn là COD đã khai báo.
- Cho xem cả đơn đã thêm Giao SG và đã hủy, nhưng đơn hủy vẫn không cho thêm vào workflow.
- Đóng chi tiết trở về đúng ngày, search, số trang/tải thêm và scroll trước đó; không reset danh sách.
- Popup nằm trên bảng Giao SG, có z-index/focus/Escape đúng; Escape trong chi tiết chỉ đóng chi tiết,
  không đóng luôn bảng cha hoặc popup khác. Cleanup listeners và bỏ response sau khi đóng/đổi context.

B. TÁI DÙNG CHỨC NĂNG HIỆN CÓ MỘT CÁCH CÓ KIỂM SOÁT
- content/content.js có fetchFullInvoiceDetail() và showInvoiceDetailModal(). Renderer hiện có
  guard isRevenueExpenditureRoute(), còn route observer có thể tự đóng modal ngoài trang Thu/Chi.
- Không chỉ gọi nguyên hàm từ trang Giao SG rồi bỏ qua route guard khiến popup không hiện/biến mất.
- Tách renderer chi tiết dùng chung hoặc thêm context explicit 'giao_sg_invoice_lookup'; giữ nguyên
  route guard cho việc tự trang trí/click hóa đơn Thu/Chi cũ, không bỏ guard toàn cục.
- Dùng normalizer footer object/array và tên mảng payment thực tế từ adapter; không nhân bản
  cả logic đọc hóa đơn sang UI hoặc sửa bằng cách đoán top-level fields.
- Có thể đưa callback xem chi tiết vào UI.createController từ content.js theo kiến trúc hiện tại.

C. CỘT KHÁCH HÀNG
- Bảng theo ngày thành 6 cột:
  Số HĐ | Thời gian | Khách hàng | Giá hóa đơn | Trạng thái MISA | Thao tác.
- Tên từ CustomerName của hóa đơn MISA (thường là CTV/khách mua trên MISA), SĐT nếu có ở dòng phụ.
  Không lấy CashierName/EmployeeName làm khách, không dùng người nhận Giao SG để điền nhầm
  tên khách trên hóa đơn MISA. Thu ngân có thể giữ dòng phụ hiện có dưới số HĐ.
- API pagging mẫu không có CustomerName/CustomerTel, nên không mặc định mapping có đủ dữ liệu.
  Ưu tiên trường đã có trong response hiện tại nếu hợp lệ; fallback getdetail read đã xác minh.
- Load bổ sung metadata cho những dòng trang đang tải/hiển thị với queue concurrency nhỏ
  (ví dụ 4), cache có key company+branch+RefID+version/TTL, dedup promise với popup chi tiết.
  Không bắn 100 request đồng thời hoặc fetch cả mọi trang/ngày trước khi người dùng cần.
- Render list trước, ô tên hiện “Đang tải…” khi bổ sung; đọc thất bại hiện “Chưa tải được” và
  có retry khi xem chi tiết/tải lại, không gán “Khách lẻ” chỉ vì request bị lỗi.
- Khi response thành công nhưng tên thật sự trống, hiện “Khách lẻ / Không có tên” theo dữ liệu.
- Đổi ngày/branch/đóng view: hủy hoặc vô hiệu hóa queue cũ. Response cũ không cập nhật dòng mới.
- Cache detail để bấm số HĐ không fetch lặp vô ích nhưng có cách reload dữ liệu mới;
  mutation/hủy từ nguồn khác không bị che bởi cache vô hạn. Trạng thái hủy phải kiểm tra lại khi Thêm.
- CustomerName/tel không lưu vào log/fixtures thật; escape text và giữ leading zero SĐT.
- colspan empty/loading/error=6; responsive không che Thao tác. Không sửa bảng Giao SG 7 cột
  hoặc bảng Tổng đơn giao 3 cột đã chốt vì đây là view Thêm từ hóa đơn riêng.

D. TEST / VERSION
- Số HĐ click/keyboard mở đúng invoice detail, xem không thêm record/không mutation.
- Route POS/Giao SG mở chi tiết được, Thu/Chi cũ không hồi quy, route observer không tự đóng nhầm.
- Đóng/Escape giữ date/page/scroll, không đóng parent; click hai hóa đơn nhanh/response trễ không lẫn.
- CustomerName từ list nếu có, fallback footer object/array; list thiếu tên nhưng detail có;
  success tên trống khác network/auth error; thu ngân khác khách hiển thị đúng.
- Queue/cache tenant-scoped, concurrency giới hạn, đổi ngày/branch không leak response cũ,
  cache được dùng chung với click chi tiết và có invalidation/reload đúng.
- Đơn hủy và đã thêm vẫn xem được, không thêm đơn hủy; read-only transport spy không save-sync.
- Test gọi production mapper/repo/controller/UI handler, không chỉ so chuỗi HTML.
- Chạy hồi quy liên quan, không tạo giao dịch thật để test; phân biệt mock pass và POS thật.
- Tăng patch manifest.version một lần từ phiên bản thực tế, hiển thị version động như đã có,
  cập nhật CHANGELOG/README/implementation-notes và báo phiên bản cũ → mới.

BÀN GIAO
Triển khai code/demo/tests/docs, báo files và kết quả checks thực tế. Hướng dẫn Reload extension
rồi F5 POS để thấy version mới. Không chỉ trả lời kế hoạch.
```
