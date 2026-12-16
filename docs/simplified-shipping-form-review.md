# Review form tiền, checkbox và đóng popup — commit fbce42b

Kiểm tra ngày 15/12/2026 bằng đọc code, test Node/DOM stub và probe formatter thật. Chưa thao tác popup trên trình duyệt MISA; không sửa code sản phẩm.

## Kết quả đạt trong phạm vi kiểm tra

- 60000 → 60.000, 1000000 → 1.000.000; giá trị chuẩn lưu là số; tổng COD = tiền hàng + ship.
- Hai select phí và hai radio được bỏ; checkbox Giao 1 phần map checked thành boolean, mặc định false khi mở mới, không bắt tick.
- Đóng/Escape/overlay dùng closePopup, vô hiệu hóa request cũ và gỡ Escape listener; form mới không dùng buffer chưa lưu.
- Snapshot đã lưu không bị đóng popup xóa mất; chế độ Sửa đọc lại cấu hình đã lưu.
- Sáu suite chạy pass: test_simplify_shipping_and_address 5 nhóm, test_giao_sg 5, test_ctv_sender_and_recovery 3, test_cancel_invoice 6, test_save_sync_auto_capture 7, test_partial_delivery 10. Tổng 36 nhóm. Không phải nghiệm thu POS thật.

## P2 — Nút chính vẫn mở lại dữ liệu đã lưu, trái yêu cầu mở mới trống

- content/content.js:2745 gọi openGiaoSgForm(draftKey, isSaved).
- Nếu có cấu hình đã lưu, bấm nút Giao SG chính mở edit mode, nạp lại người nhận/tiền/checkbox. Nút Sửa bên cạnh cũng làm việc này.
- Vì vậy “đóng rồi mở lại luôn trống” chỉ đúng với dữ liệu chưa lưu, không đúng sau khi đã lưu cấu hình.
- Sửa theo đặc tả: nút Giao SG mở mới với editMode=false; chỉ nút Sửa mở editMode=true. Mở/đóng form mới không xóa snapshot cũ; chỉ Lưu mới thay snapshot đúng draft. Test từ handler nút chính thay vì chỉ gọi openShippingModal với currentConfig tự chọn.

## P2 — Paste số sai định dạng bị biến thành khoản tiền hợp lệ

- partial-delivery/ui.js:1135–1152 chỉ chặn ký tự ngoài digit/dấu chấm/phẩy/space rồi xóa mọi dấu phân cách.
- Probe handleCurrencyInput với raw `60,5`: kết quả `605`, không có data-invalid. Chuỗi có dấu phân cách sai không được âm thầm hiểu thành khoản khác.
- Cần phân biệt typing digit chưa định dạng với paste chuỗi có dấu phân cách; paste chỉ chấp nhận chuỗi integer hoặc nhóm nghìn hợp lệ. Giữ trạng thái lỗi cho format không hợp lệ, không vô tình cản thao tác sửa giữa chuỗi đã format.
- Regression: paste 60.000/60,000 hợp lệ; 60,5 hoặc 1..000 không tự đổi thành tiền hợp lệ; âm/chữ/overflow vẫn bị chặn.

## P3 — Delete tại dấu chấm không xóa được

- Với `60.000`, caret trước dấu chấm (index 2), Delete cho raw `60000`, formatter trả `60.000` với caret vẫn index 2; lặp Delete không có tác dụng.
- Cần xử lý inputType/beforeinput hoặc thao tác xóa sát phân cách có chủ đích, giữ caret hợp lý; test Backspace/Delete hai bên dấu chấm bằng chuỗi thao tác thực tế.

## Giới hạn test hiện tại

DOM stub không tự parse attributes thành giá trị input/checked và test reset chủ yếu kiểm tra remove/listener/snapshot, chưa mô phỏng đầy đủ nhập → đóng → mở mới từ nút POS. Nên bổ sung test tích hợp handler mở mới/Sửa và trình duyệt/demo trước nghiệm thu.
