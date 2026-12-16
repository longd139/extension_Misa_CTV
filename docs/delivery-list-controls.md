# Giao SG — thanh trên và thao tác nhận nhanh (1.0.23)

- Nút quản lý Giao SG được chuyển lên cạnh **HĐ lưu tạm** trên thanh đầu POS. Badge vẫn là số đơn chưa hoàn tất theo quy tắc hiện có. Nút GIAO SG ở khu vực thanh toán vẫn dùng để cấu hình giao hàng cho giỏ đang soạn.
- Các bảng danh sách trong Giao SG dùng thứ tự `createdAt` tăng dần: đơn mới thêm vào cuối. Không sắp theo `updatedAt`, nên cập nhật đơn cũ không làm đơn chạy xuống cuối. Bản ghi cũ thiếu ngày tạo dùng ngày hóa đơn; nếu vẫn thiếu thì nằm đầu bảng, khóa hồ sơ làm tiêu chí phụ ổn định.
- Cột thao tác có **⋯** để mở Chi tiết hoặc Sửa/Bổ sung giao SG. Menu dùng popover gốc của trình duyệt để không bị cắt bởi vùng cuộn bảng.
- Đơn đang giao, chưa nhận hàng hoàn về/nhập kho, không trong quá trình hủy, có nút **Đã nhận**. Bấm nút tương đương **Khách nhận toàn bộ** trong Chi tiết. Đây là ghi nhận kết quả giao hàng, không phải xác nhận shipper nhận hàng hoặc nhập kho.
- Luồng nhận nhanh vẫn kiểm tra revision trong repository, ghi actor/operationId/audit; khóa thao tác lặp khi đang lưu, tải lại dữ liệu sau thành công hoặc lỗi. Không tự thao tác MISA, không tự đóng ca giao.

Cập nhật: Reload extension ở thư mục nguồn, hoàn tất công việc đang soạn trước khi tải lại tab POS. Chưa dùng đơn thật để kiểm thử nút Đã nhận.

Kiểm thử: `node --test test_delivery_list_controls.js`, `node test_giao_sg.js`, `node test_extension_version.js`, `node test_close_delivery_shift.js`, `node test_cancel_terminal.js`, `node test_partial_delivery.js`.
