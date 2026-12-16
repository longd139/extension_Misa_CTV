# Giao SG: ảnh, báo hoàn và sửa COD — 1.0.29

## Cập nhật 1.0.30

- Cột Hoàn hàng chỉ hiển thị nút, bỏ chữ thống kê bên cạnh/bên dưới.
- Sửa COD và phí ship trực tiếp ở hai ô có nhãn, bấm **Lưu COD & ship** để lưu cùng lúc. Khi phí ship cộng vào COD, đổi phí tự điều chỉnh COD tương ứng, giữ nguyên phần tiền hàng. Đơn shop trả ship hoặc thu ship riêng giữ nguyên COD khi đổi phí. Báo hoàn không tự thay COD.
- Ô **Lý do khách trả hàng** giải thích rõ cần nhập trước khi báo hoàn trên đơn không cho giao một phần.
- Lịch sử hiển thị biểu tượng kèm tên thao tác tiếng Việt, thời gian và người thao tác. Không hiển thị mã sự kiện hay số revision; dữ liệu audit vẫn đầy đủ bên dưới.

Phần bên dưới mô tả bản 1.0.29, thao tác sửa phí ship đã được thay bằng hai ô sửa trực tiếp ở bản 1.0.30.

Trong chi tiết đơn đã bàn giao, bảng gồm Sản phẩm/SKU (kèm ảnh), Gửi, Giá trị hàng (HĐ), Hoàn hàng.

- Ảnh tra từ `https://tra-cuu-misa.pages.dev/api/products` bằng SKU đầy đủ, so khớp chính xác biến thể. Không gửi token/cookie MISA. Không tìm thấy ảnh, mất mạng hoặc trùng nhiều sản phẩm thì dùng ô giữ chỗ. Không tải JSON toàn bộ kho.
- Giá trị hàng là `TotalAmount` của dòng hóa đơn đã ghi nhận, bao gồm ảnh hưởng chiết khấu của dòng; không phải đơn giá niêm yết hay COD. Hóa đơn thiếu giá trị được ghi rõ chưa có dữ liệu. Snapshot bàn giao vẫn được giữ khi cập nhật MISA.
- Gửi 1 chiếc: bấm Hoàn báo cần hoàn 1 chiếc ngay. Gửi từ 2 chiếc: popup nhập **tổng** số cần hoàn của dòng, không phải số cộng thêm. Các chiếc còn lại trong dòng được ghi nhận khách nhận. Các dòng khác không bị thay đổi.
- Báo hoàn không đồng nghĩa shop đã nhận hàng; không thay `receivedQty`/`restockedQty`. Nhận về vẫn dùng luồng xác nhận hàng hoàn riêng.
- Đơn ban đầu không cho giao một phần vẫn cần nhập lý do ngoại lệ trước khi báo hoàn. Không báo hoàn vượt số gửi hoặc thấp hơn số shop đã nhận/nhập kho; khóa thao tác trên đơn hủy/chưa bàn giao và dòng khác số lượng MISA.
- COD chỉnh riêng bằng ô COD cần thu và nút Lưu COD ngay dưới bảng. Không tự giảm COD khi báo hoàn. Giữ phí ship, cách thu phí lịch sử và kiểm tra revision/audit. Nếu phí ship cộng vào COD, COD mới phải ít nhất bằng phí đó; cần sửa phí ship thì vào Sửa giao SG.
- Nút Khách nhận phần còn lại giữ số đã báo hoàn. Nút nhận nhanh ở danh sách không xuất hiện cho đơn đã có hàng cần hoàn.

Kiểm thử tự động tại `test_delivery_returns.js` dùng dữ liệu giả lập và repository trong bộ nhớ, kiểm tra popup/không popup, đúng giá trị hóa đơn, giữ COD khi báo hoàn, cập nhật COD độc lập, không ghi nhận shop đã nhận hàng và ảnh đúng SKU. Chưa kiểm thử trên đơn MISA thật.
