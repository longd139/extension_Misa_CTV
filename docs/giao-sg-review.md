# Review Giao SG sau commit cb48b69

Kiểm tra source và test mô phỏng; chưa quan sát popup trên trình duyệt MISA thật. Không sửa code sản phẩm hoặc tạo giao dịch MISA.

## Kết luận

Công thức COD và bộ đếm menu sau hủy đúng trong các test đã chạy. Popup có đủ nhóm thông tin đã yêu cầu nhưng còn lỗi dữ liệu người gửi và recovery; chưa đủ cơ sở nghiệm thu toàn bộ.

## P1 — Recovery mất địa chỉ và COD

- `partial-delivery/misa-adapter.js`, nhánh MISA_SUCCEEDED_AWAITING_DETAIL: khi getdetail lỗi, savePendingIntent ghi đè cùng intent nhưng thiếu shippingConfig/generationId. store.savePendingIntent dùng put thay thế toàn bộ object.
- Probe production controller + repository: trước getdetail lỗi có shippingConfig; sau lỗi pending MISA_SUCCEEDED_AWAITING_DETAIL không còn shippingConfig.
- `partial-delivery/ui.js:636`: nút retry gọi api.retryPendingIntent mà không truyền shippingConfig, dù content.js đã có tham số nhận trường này. Vì vậy cả intent còn cấu hình ở nhánh lỗi lưu/network cũng có thể khôi phục record với shippingConfig null.
- Sửa: giữ snapshot/generation trong mọi trạng thái pending, lấy pending từ repository theo intentId khi recovery (không chỉ tin UI), truyền snapshot đầy đủ vào create record. Giữ kiểm tra tenant/RefID/RefNo. Test lỗi detail, lỗi DB, uncertain và reload → retry → địa chỉ/COD/cờ giao 1 phần không đổi.

## P1 — Chọn CTV mới có thể trộn SĐT/địa chỉ người gửi cũ

- `partial-delivery/ui.js`, handler #pd-sg-src-pos: luôn cập nhật tên nhưng chỉ cập nhật tel/address nếu nguồn mới có giá trị; thiếu trường thì giữ giá trị cũ.
- Probe DOM tối thiểu gọi openShippingModal thật: người gửi A có PHONE-A/ADDRESS-A; chọn CTV B thiếu tel/address → form thành CTV B + PHONE-A + ADDRESS-A.
- Validation vẫn có thể chấp nhận thông tin hỗn hợp này, dẫn tới sai người gửi/địa chỉ.
- Sửa: khi chọn thay nguồn, thay toàn bộ tên/tel/address/customerId; thiếu trường phải xóa giá trị cũ và báo nhập bổ sung. Nếu form đã có dữ liệu, xác nhận trước khi thay kể cả popup mới chưa từng lưu (hiện chỉ confirm khi currentConfig tồn tại). Áp dụng chính sách rõ ràng cho nguồn mẫu shop.
- Test chọn CTV mới thiếu một/hai trường sau dữ liệu nhập tay/mẫu shop; không giữ thông tin người cũ và không sửa người nhận.

## P2 — Chưa lấy SĐT/địa chỉ CTV từ MISA

- `content/content.js:2631`: getPosCustomer chỉ lấy tên qua extractCurrentCustomerFromDOM rồi trả tel/address/customerId rỗng cố định.
- Vì vậy nút lấy CTV hiện chỉ điền tên; không có khả năng tự lấy địa chỉ/SĐT dù khách POS có các trường này.
- Đây là giới hạn tích hợp, không phải API đã hoạt động đầy đủ. Cần đọc dữ liệu khách đang chọn/API đọc đã xác minh; nếu thiếu bằng chứng, giữ fallback nhập tay và ghi rõ giới hạn. Không đoán endpoint hoặc lấy khách gần nhất.

## Phần kiểm tra đạt

- test_giao_sg.js: 5/5 nhóm pass.
- test_cancel_invoice.js: 6/6 nhóm pass.
- test_save_sync_auto_capture.js: 7/7 nhóm pass.
- test_partial_delivery.js: 10/10 nhóm pass.
- COD: tiền hàng 500000 + ship 30000 → 530000 khi cộng ship; thu ship riêng → COD 500000 + phí riêng 30000; shop chịu ship → COD 500000.
- parseVndAmount xử lý 30.000 thành 30000, chặn rỗng/âm/sai định dạng trong trường hợp thông thường.
- menuBadgeCount loại hóa đơn đã xác nhận hủy, hoàn tất; 0 thì DOM badge display:none. Nhánh onCancelConfirmed gọi refreshBadge và refreshIfOpen; menu có refresh khi được scanner kiểm tra lại.
- Nhóm cảnh báo đơn hủy còn nghĩa vụ hàng vẫn được giữ riêng; giảm badge không tự thay số lượng hàng.
- Lý do tối thiểu 1 ký tự được dùng ở domain; test dấu chấm và rỗng pass.

## Giới hạn và bước sửa

Các test Giao SG hiện không bao phủ thao tác popup thật hay hành trình khôi phục đầy đủ bằng nút retry. Bổ sung regression tests cho các lỗi trên trước khi tuyên bố hoàn tất. Sau sửa, kiểm tra demo/trình duyệt đã có quyền truy cập; không tạo đơn MISA thật chỉ để thử. Các nhận định này không thay thế nghiệm thu DOM/correlation với giỏ POS thật.
