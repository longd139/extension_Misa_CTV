# Điền phiếu kiểm kê MISA — v1.0.22

## Cập nhật và sử dụng

1. Vào `chrome://extensions`, Reload tiện ích đang trỏ đến thư mục nguồn `D:\FPT\project\support_cobodenim\toolCalcCTV`. Nếu đang cài từ thư mục release khác, cập nhật các file runtime vào vị trí cài đó theo hướng dẫn bản cài; giữ dữ liệu và ID extension hiện có. Hoàn tất hoặc đóng các phiếu đang soạn trước khi tải lại MISA.
2. F5 trang quản trị báo cáo tra cứu và tab MISA. Không có nút kiểm kê nổi trên trang nữa. Mở bảng bằng cách bấm biểu tượng extension trên thanh Chrome → **Kiểm kê kho MISA → Mở bảng kiểm kê**. Popup extension tự đóng sau khi bảng đã mở trên tab hiện tại.
3. Trên trang `admin-reports` hoặc `admin-reports.html`: đăng nhập admin, mở bảng từ popup extension rồi bấm **Tải báo cáo đã duyệt**. Dùng **Chọn tất cả / Bỏ chọn tất cả** hoặc chọn từng báo cáo, xem số báo cáo đã chọn rồi bấm **Chuyển báo cáo đã chọn**. Chỉ lấy báo cáo theo từng size đang chờ xử lý MISA; báo cáo đã hoàn tất không xuất hiện. Nội dung được đọc lại, kiểm tra revision và job đang chạy trước khi chuyển. Chọn tất cả không tự cộng gộp SKU trùng hoặc tự chuyển dữ liệu.
4. Trên MISA mở **Thêm mới / Sửa kiểm kê kho**. Mở bảng từ popup extension rồi bấm **Lấy dữ liệu đã chuyển**, kiểm tra bảng SKU và số lượng. Bảng chỉ nhận dữ liệu báo cáo đã chuyển; không còn phần chọn file hoặc dán SKU thủ công.
5. Bấm **Điền vào phiếu đang mở**. Không thao tác lên phiếu khi đang chạy; nếu cần, bấm **Dừng**. Tương tác bàn phím/chuột trực tiếp vào MISA cũng yêu cầu dừng lượt điền.
6. Kiểm tra kết quả và từng dòng trên MISA. **Tự bấm Lưu / Xử lý**. Extension không bấm hai nút này, không gọi API lưu/xử lý phiếu và không đánh dấu báo cáo đã đối soát. Sau khi bạn hoàn tất MISA, dùng luồng đồng bộ/đối soát hiện có trên website.

## Quy tắc nhập

- Tối đa 200 SKU mỗi lượt, số lượng nguyên 0–100.000. SKU phải gồm size; không bỏ đuôi size, không ghép SKU gần giống. Số 0 hợp lệ, ô trống không phải 0.
- Không tự gộp hai báo cáo có cùng SKU, kể cả số lượng bằng nhau. Các báo cáo phải cùng chi nhánh. Admin cần chọn phạm vi và thời điểm kiểm đếm phù hợp.
- Báo cáo chỉ có size còn hoặc tổng số lượng không được suy ra số lượng từng biến thể.
- Dòng SKU có sẵn và số lượng đúng được giữ nguyên. Nếu khác, mặc định dừng. Muốn thay số lượng, bật **Cho phép thay số lượng các SKU đã có trên phiếu**.
- Đơn vị phải là đơn vị gốc đang hoạt động, hệ số 1. Hàng có quản lý lô/serial cần thao tác trực tiếp. Dòng cũ chưa quan sát được API đơn vị/tồn kho phải chọn lại SKU hoặc dùng phiếu mới.
- Khi lỗi, dừng ở SKU hiện tại và thông báo số dòng còn lại. Các dòng đã điền vẫn ở phiếu, dòng đang sửa có thể chưa hoàn tất; không tự xóa/hoàn tác hoặc tự chạy lại toàn bộ.
- Dữ liệu chuyển giữa hai tab chỉ nằm trong `chrome.storage.session` do service worker quản lý; chỉ trang admin tra cứu được gửi và trang MISA của shop được nhận. Không lưu token/cookie vào gói dữ liệu. Reload/cập nhật extension hoặc khởi động lại trình duyệt sẽ xóa gói chuyển.
- File/bản chuyển là ảnh chụp dữ liệu tại lúc admin chọn, không tự cập nhật khi báo cáo đổi về sau. Luôn kiểm tra thời điểm kiểm đếm và số lượng trước khi Lưu.

Ví dụ dán từ Excel (hai cột ngăn bằng Tab):

```text
SKU	Số lượng
ACC01-LK-L	2
ACC01-LK-M	0
```

## Ánh xạ và kiểm thử

Đã đọc giao diện MISA của shop ngày 16/12/2026: cửa sổ `frmAuditwardDetail-*`, bảng ExtJS `MISAGrid`, cột **Mã SKU** bind `InventoryItemID`, editor `MISAComboBox` dùng `displayField=SKUCode`, `valueField=InventoryItemID`, picker `boundlist`; số lượng thực đếm là `QuantityAudit`. Các cột ẩn và cột giá trị `ValueInAudit` không được dùng.

Adapter mở cell editor thật, gõ SKU bằng `setRawValue` + `doQuery`, chọn node picker khớp chính xác, chờ API đơn vị và tồn kho GET của chính MISA thành công, xác minh ID và đơn vị rồi nhập `QuantityAudit` qua editor. Chờ kiểm tra ổn định để không ghi nhận thành công trước callback tải dữ liệu về muộn. Không ghi trực tiếp model/store hoặc gọi sync/save.

Đã chạy `node --test test_stocktake.js test_stocktake_loading.js` (20 ca), `node test_extension_version.js`, `node test_auth_context.js`, kiểm tra cú pháp và builder bản cài. Kiểm thử adapter dùng mô hình ExtJS giả lập theo ánh xạ đã quan sát; kiểm thử tích hợp nạp mã chạy chính các entry đóng gói ở các ngữ cảnh độc lập, nhận dữ liệu, đọc dữ liệu dán và mở từ popup. Chưa chạy tự điền trọn lượt trên phiếu MISA thật; cần kiểm tra một lượt nhỏ sau khi Reload extension. Chưa lưu hay xử lý chứng từ thật để kiểm thử.

## Bảo trì mã đóng gói

Sau khi sửa các module `content/stocktake-*.js`, chạy `node tools/build_stocktake.js`. Manifest và service worker dùng ba file `.entry.js` sinh tự động để mỗi ngữ cảnh MAIN/content/worker có core riêng trong cùng một lần nạp, không phụ thuộc biến global hoặc thứ tự nạp giữa các content script. Không sửa file entry trực tiếp. `node tools/build_stocktake.js --check` và builder bản cài sẽ báo lỗi nếu entry chưa được cập nhật.
