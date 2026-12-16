# Changelog

## [1.0.38] - 2026-12-16 (Asia/Ho_Chi_Minh)
### Sửa lỗi
- Không khởi tạo bridge POS/phiên/khách hàng/kiểm kê trên frame origin rỗng, `null`, không phải HTTP(S), hoặc sandbox có origin thực tế `null` dù URL hiển thị HTTPS. Khắc phục lỗi `Invalid target origin 'null'` và gửi sai origin trên frame nhúng.
- Bỏ fallback gửi `postMessage` tới `*`; giữ kiểm tra cùng cửa sổ/cùng origin. Rebuild các entry kiểm kê từ source.
- Tăng version 1.0.37 → 1.0.38.

### Kiểm tra đã chạy
- `node --test test_opaque_frame.js test_auth_context.js test_selected_customer_context.js test_stocktake.js test_stocktake_loading.js` — 28 kiểm thử qua, gồm sandbox/null-origin và hồi quy phiên đăng nhập/khách hàng/điền phiếu.
- Builder xác minh entry, cú pháp, tài nguyên/ZIP.

## [1.0.37] - 2026-12-16 (Asia/Ho_Chi_Minh)
### Thay đổi
- Màn hình Xác nhận trả bỏ ô/cột nhập số lượng thực nhận. Chỉ tích chọn dòng đã nhận đủ; xác nhận ghi nhận toàn bộ số còn thiếu của dòng đó, không ảnh hưởng dòng chưa chọn.
- Bổ sung hướng dẫn, chặn bấm gửi lặp và giữ cùng dữ liệu/mã thao tác khi thử lại sau lỗi, tránh nhận cộng đôi.
- Tăng version 1.0.36 → 1.0.37.

### Kiểm tra đã chạy
- `node --test test_delivery_returns.js test_partial_delivery.js test_delivery_summary_and_no_restock.js` — chọn đúng dòng, nhận số còn thiếu sau lần nhận trước, chống gửi lặp/thử lại khi mất phản hồi.
- Builder xác minh entry, cú pháp, tài nguyên/ZIP. Dùng dữ liệu kiểm thử giả lập, không thao tác đơn MISA thật.

## [1.0.36] - 2026-12-16 (Asia/Ho_Chi_Minh)
### Thay đổi
- Đổi tên nút “Nhận hàng nhiều đơn” trên thanh đầu Giao SG thành “Xác nhận trả”.
- Tăng version 1.0.35 → 1.0.36.

### Kiểm tra đã chạy
- Builder xác minh entry, cú pháp, tài nguyên/ZIP.

## [1.0.35] - 2026-12-16 (Asia/Ho_Chi_Minh)
### Sửa lỗi
- Cửa sổ xem sản phẩm/hóa đơn mở từ Giao SG bị che bởi popup Giao SG: CSS nền có `z-index !important` ghi đè mức inline. Đặt lớp hiển thị riêng theo `data-pd-context` cao hơn popup Giao SG, bỏ mức inline không có hiệu lực. Giữ nguyên cách đóng/quay lại và dữ liệu đơn.
- Tăng version 1.0.34 → 1.0.35.

### Kiểm tra đã chạy
- `node --test test_invoice_list_detail_customer.js test_delivery_returns.js` — hồi quy mở chi tiết hóa đơn và thao tác giao hàng trên dữ liệu giả lập.
- Builder xác minh entry, cú pháp, tài nguyên/ZIP.

## [1.0.34] - 2026-12-16 (Asia/Ho_Chi_Minh)
### Thay đổi
- Bấm ảnh sản phẩm trong bảng chi tiết Giao SG để mở ảnh lớn, kèm tên và SKU. Ảnh vừa màn hình, giữ tỷ lệ; hỗ trợ Enter/Space trên ảnh, nút Đóng, Esc hoặc bấm nền ngoài để đóng.
- Ảnh thiếu/lỗi không mở cửa sổ trống; có thông báo nếu ảnh lớn tải lỗi. Chỉ mở một cửa sổ ảnh mỗi lần, không thay đổi dữ liệu đơn.
- Tăng version 1.0.33 → 1.0.34.

### Kiểm tra đã chạy
- `node --test test_delivery_returns.js` — hồi quy luồng chi tiết/sản phẩm và giao hàng trên dữ liệu giả lập.
- Builder xác minh entry, cú pháp, tài nguyên/ZIP.

## [1.0.33] - 2026-12-16 (Asia/Ho_Chi_Minh)
### Thay đổi
- Bấm số hóa đơn trong danh sách Giao SG mở trình xem sản phẩm/chi tiết hóa đơn có sẵn của extension, tra đúng RefID và tenant. Áp dụng các tab dùng chung bảng danh sách.
- Mã hóa đơn có kiểu liên kết, hỗ trợ bàn phím, trạng thái đang tải và chống bấm lặp. Giữ Chi tiết trong menu để vào màn hình quản lý giao hàng.
- Tăng version 1.0.32 → 1.0.33.

### Kiểm tra đã chạy
- `node --test test_delivery_returns.js test_invoice_list_detail_customer.js test_delivery_list_controls.js` — kiểm tra đúng trình xem/RefID, chống bấm lặp, lỗi đọc cho phép thử lại và hồi quy danh sách.
- Builder xác minh entry, cú pháp, tài nguyên/ZIP. Kiểm thử giả lập, không ghi dữ liệu MISA.

## [1.0.32] - 2026-12-16 (Asia/Ho_Chi_Minh)
### Thay đổi
- Thiết kế lại thẻ thông tin đơn: số hóa đơn/ngày ở đầu, chia nhóm CTV, người nhận và COD; nhãn phụ nhỏ, giá trị chính nổi bật. Bỏ các dấu phân cách `|` và Revision khỏi thẻ.
- Ẩn mã đợt/người giao ở chi tiết; rút gọn cảnh báo ca cũ trên danh sách và màn hình bàn giao, bỏ nội dung lặp/mã kỹ thuật. Giữ nút chuyển ca và thao tác sửa/hoàn tác bàn giao.
- Tăng version 1.0.31 → 1.0.32.

### Kiểm tra đã chạy
- `node --check partial-delivery/ui.js` và `node --test test_delivery_returns.js test_close_delivery_shift.js test_refresh_from_misa.js test_handover_and_return_notes.js`.
- Builder xác minh entry, cú pháp, tài nguyên/ZIP. Kiểm thử giả lập, không thao tác đơn MISA thật.

## [1.0.31] - 2026-12-16 (Asia/Ho_Chi_Minh)
### Thay đổi
- Lịch sử thao tác bỏ icon, thay bằng dấu chấm và đường dọc nối các mốc; giữ tên thao tác tiếng Việt, thời gian, người thao tác và ghi chú. Bỏ đường phân cách ngang giữa các mốc.
- Tăng version 1.0.30 → 1.0.31.

### Kiểm tra đã chạy
- `node --test test_delivery_returns.js` và builder xác minh entry, cú pháp, tài nguyên/ZIP.

## [1.0.30] - 2026-12-16 (Asia/Ho_Chi_Minh)
### Thay đổi
- Cột Hoàn hàng chỉ giữ nút thao tác, bỏ phần chữ số đã báo hoàn/shop đã nhận về.
- Thêm ô Phí ship cạnh COD, có nhãn và mô tả công dụng. Lưu chung COD & ship; khi ship đang cộng vào COD, thay phí sẽ cập nhật COD tương ứng và giữ nguyên tiền hàng. Giữ cách thu ship riêng/shop trả của đơn cũ. Báo hoàn vẫn không tự đổi COD.
- Ô lý do có tiêu đề Lý do khách trả hàng và hướng dẫn rõ thời điểm cần nhập.
- Lịch sử dùng biểu tượng và tên thao tác tiếng Việt, bỏ mã sự kiện và số phiên bản khỏi giao diện; dữ liệu audit/revision vẫn giữ nguyên.
- Tăng version 1.0.29 → 1.0.30.

### Kiểm tra đã chạy
- `node --test test_delivery_returns.js test_complete_shipping_info_editor.js test_delivery_list_controls.js test_extension_version.js` — kiểm tra báo hoàn, sửa COD/ship, giữ dữ liệu nháp, ship riêng/shop trả, lịch sử dễ đọc và hồi quy thông tin giao hàng.
- Builder xác minh entry, cú pháp, tài nguyên và ZIP. Dữ liệu kiểm thử giả lập, không thao tác đơn MISA thật.

## [1.0.29] - 2026-12-16 (Asia/Ho_Chi_Minh)
### Thay đổi
- Bảng chi tiết đối soát Giao SG thêm ảnh từ trang tra cứu theo đúng SKU và cột giá trị dòng hàng trên hóa đơn; không lấy giá bán hiện tại thay cho giá hóa đơn.
- Thay các cột kết quả cũ bằng Hoàn hàng: gửi 1 chiếc thì báo hoàn ngay, gửi nhiều chiếc thì chọn tổng số cần hoàn trong popup. Chỉ báo cần mang hàng về; shop vẫn xác nhận nhận hàng sau.
- Chỉnh và lưu COD ngay dưới bảng, giữ phí ship/quy tắc thu phí. Báo hoàn không tự giảm COD. Giữ kiểm tra revision, lịch sử thao tác và lý do ngoại lệ giao một phần.
- Nút nhận phần còn lại giữ số đã báo hoàn; nút nhận nhanh ở danh sách không ghi đè đơn đã báo hoàn.
- Tăng version 1.0.28 → 1.0.29.

### Kiểm tra đã chạy
- `node --test test_delivery_returns.js test_delivery_list_controls.js test_optional_recipient_and_7col.js test_complete_shipping_info_editor.js test_partial_delivery.js test_refresh_from_misa.js`.
- `node --test test_delivery_summary_and_no_restock.js test_handover_and_return_notes.js test_cancel_invoice.js test_cancel_terminal.js test_refresh_products_after_exchange.js test_extension_version.js`.
- Kiểm thử dùng dữ liệu giả lập/bộ nhớ, không thao tác Lưu/Xử lý trên MISA. Builder xác minh entry, cú pháp, tài nguyên và ZIP.

## [1.0.28] - 2026-12-16 (Asia/Ho_Chi_Minh)
### Thay đổi
- Tách phần tổng cuối bảng Giao SG thành **Tổng hàng**, **Tổng ship** và **Tổng cộng**; hai dòng thành phần nhỏ hơn, tổng cộng in đậm. Giữ số liệu/quy tắc COD, ghi chú ship riêng và giá hóa đơn cũ.
- Tăng version 1.0.27 → 1.0.28.

### Kiểm tra đã chạy
- Kiểm tra cú pháp UI và builder xác minh entry, cú pháp, tài nguyên và ZIP.

## [1.0.27] - 2026-12-16 (Asia/Ho_Chi_Minh)
### Thay đổi
- Bỏ dòng **Ca giao đang mở: [mã ca]** và các badge đi kèm khỏi thẻ ca trên tab Đang giao. Giữ thống kê, liên kết đơn cần cập nhật và thao tác hoàn thành ca.
- Tăng version 1.0.26 → 1.0.27.

### Kiểm tra đã chạy
- `node --check partial-delivery/ui.js`, suite đóng ca và builder kiểm tra cú pháp/tài nguyên/ZIP.

## [1.0.26] - 2026-12-16 (Asia/Ho_Chi_Minh)
### Thay đổi
- Giữ tiêu đề **CTV (người gửi)** trên một dòng ở các bảng Giao SG.
- Giữ nút **Đã nhận** và **⋯** cùng hàng trong cột thao tác, không co/đẩy nút xuống dòng.
- Tăng version 1.0.25 → 1.0.26.

### Kiểm tra đã chạy
- `node --check partial-delivery/ui.js`, suite điều khiển danh sách Giao SG và builder kiểm tra cú pháp/tài nguyên/ZIP.

## [1.0.25] - 2026-12-16 (Asia/Ho_Chi_Minh)
### Thay đổi
- Bỏ badge **Thiếu thông tin người nhận** khỏi cột trạng thái Giao SG theo yêu cầu.
- Tăng version 1.0.24 → 1.0.25.

### Kiểm tra đã chạy
- `node --check partial-delivery/ui.js` và kiểm tra vị trí sinh badge; builder bản cài xác minh cú pháp, tài nguyên và ZIP.

## [1.0.24] - 2026-12-16 (Asia/Ho_Chi_Minh)
### Thay đổi
- Sửa nút Giao SG bị xuống dòng và cắt tại ô tìm kiếm: gắn nút cạnh toàn bộ khối HĐ lưu tạm trên `.misa-toolbar-left`, thay vì bên trong wrapper con có chiều rộng 120px.
- Giữ thanh công cụ một hàng và cho vùng tab hóa đơn co lại khi thiếu chỗ. Tăng version 1.0.23 → 1.0.24.

### Kiểm tra đã chạy
- Đọc cấu trúc/kích thước DOM POS thật để xác định wrapper gây lỗi; kiểm tra trình duyệt với fixture thanh rộng 518px: hai nút cùng trục ngang, Giao SG nằm trong header và không đè ô tìm kiếm.
- `node --test test_delivery_list_controls.js`: 6 ca pass, thêm hồi quy gắn nút ngoài wrapper cố định; builder bản cài kiểm tra cú pháp/tài nguyên/ZIP.

## [1.0.23] - 2026-12-16 (Asia/Ho_Chi_Minh)
### Thay đổi
- Chuyển lối mở quản lý Giao SG từ menu 9 chấm lên thanh đầu POS, cạnh **HĐ lưu tạm**, giữ badge số đơn; tránh tạo trùng khi POS render lại.
- Sắp danh sách đơn theo thời điểm thêm vào Giao SG từ cũ đến mới để đơn mới luôn ở cuối; không đổi vị trí theo lần sửa thông tin gần nhất.
- Gom Chi tiết và Sửa/Bổ sung giao SG vào menu **⋯**; thêm nút **Đã nhận** ngay tại dòng cho đơn đang giao đủ điều kiện, dùng lại API markAllAccepted với revision, operationId và audit. Chặn nhấp lặp trong lúc lưu, không hiện cho đơn chờ bàn giao/hoàn tất/hủy hoặc đã nhận hàng về/nhập kho.
- Tăng version 1.0.22 → 1.0.23; không sửa dữ liệu đơn cũ hay tự gọi API ghi MISA.

### Kiểm tra đã chạy
- `node --test test_delivery_list_controls.js`: 5 ca pass, gồm thứ tự ổn định, header không trùng, điều kiện nút nhanh, một lần nhấp tạo một sự kiện nhận toàn bộ và xử lý lỗi/retry.
- Các suite Giao SG, quản lý phiên bản, đóng ca, hủy terminal và Giao 1 phần pass. Builder bản cài kiểm tra cú pháp, tài nguyên và ZIP.
- Đã xác nhận nút **HĐ lưu tạm** trên POS hiện tại để gắn nút mới; chưa cập nhật extension đang chạy hoặc ghi nhận đã nhận trên đơn thật.

## [1.0.22] - 2026-12-16 (Asia/Ho_Chi_Minh)
### Thay đổi
- Thêm Chọn tất cả / Bỏ chọn tất cả và số báo cáo đang chọn khi chuyển kiểm kê; chỉ chọn báo cáo đủ điều kiện, không tự chuyển dữ liệu khi bấm Chọn tất cả.
- Yêu cầu nhóm báo cáo đang xử lý từ API, tiếp tục loại báo cáo đối soát xong; giữ kiểm tra revision, trùng SKU, chi nhánh và job đang chạy trước khi chuyển.
- Tăng version 1.0.21 → 1.0.22; cập nhật các entry đóng gói.

### Kiểm tra đã chạy
- `node --test test_stocktake.js test_stocktake_loading.js`: 21 ca pass, gồm chọn/bỏ chọn tất cả, bỏ chọn từng báo cáo, trạng thái nút chuyển và loại báo cáo hoàn tất.
- Kiểm tra entry khớp source và builder bản cài kiểm tra cú pháp, tài nguyên, ZIP.

## [1.0.21] - 2026-12-16 (Asia/Ho_Chi_Minh)
### Thay đổi
- Bỏ phần chọn file JSON/TSV, hướng dẫn dán Excel, ô dán SKU/số lượng và nút Kiểm tra dữ liệu khỏi bảng kiểm kê theo yêu cầu. Giữ luồng nhận báo cáo đã chuyển và xem trước trước khi điền.
- Tăng version 1.0.20 → 1.0.21; cập nhật entry đóng gói và hướng dẫn.

### Kiểm tra đã chạy
- `node --test test_stocktake.js test_stocktake_loading.js`: 20 ca pass; kiểm tra phần nhập thủ công đã biến mất và nhận báo cáo vẫn hoạt động.
- Builder bản cài kiểm tra entry khớp source, cú pháp, tài nguyên và ZIP.

## [1.0.20] - 2026-12-16 (Asia/Ho_Chi_Minh)
### Thay đổi
- Bỏ nút kiểm kê nổi trên website/MISA; chuyển lối mở vào popup extension: **Kiểm kê kho MISA → Mở bảng kiểm kê**. Chỉ tạo bảng trên trang khi người dùng mở từ extension, có thông báo khi tab chưa được tải lại hoặc không hỗ trợ.
- Sửa lỗi thiếu `validateBundle`: đóng gói core riêng cùng từng entry MAIN/content/worker, dùng tham chiếu nội bộ thay vì phụ thuộc biến global của các script/ngữ cảnh khác.
- Thêm kiểm tra entry khớp source trước khi đóng gói. Tăng version 1.0.19 → 1.0.20.

### Kiểm tra đã chạy
- `node --test test_stocktake.js test_stocktake_loading.js`: 20 ca pass, gồm nhận dữ liệu và parse SKU/số lượng qua entry thực, core độc lập từng world, global CommonJS ngoại lai, mở từ popup, không tự tạo nút nổi và xử lý tab cũ.
- `node test_extension_version.js`, `node test_auth_context.js`, kiểm tra cú pháp và builder bản cài pass. Chưa tự lưu/xử lý phiếu MISA thật.

## [1.0.19] - 2026-12-16 (Asia/Ho_Chi_Minh)
### Thay đổi
- Thêm chuyển các báo cáo tồn theo từng size đã duyệt từ trang quản trị tra cứu vào bộ nhớ phiên extension; kiểm tra revision, chi nhánh, loại báo cáo và trùng SKU.
- Thêm bảng xem trước và tự điền phiếu kiểm kê MISA qua cell editor ExtJS: chọn đúng SKU trong danh sách, chờ API đơn vị và tồn kho, điền số lượng thực đếm từng size và kiểm tra lại. Không tự Lưu / Xử lý hoặc tự hoàn tất đối soát.
- Hỗ trợ dán hai cột Excel hoặc file JSON/TSV; có Dừng, cập nhật dòng có sẵn theo lựa chọn, báo lỗi và giữ các dòng đã điền để kiểm tra.
- Tăng version 1.0.18 → 1.0.19; không thay dữ liệu Giao SG hoặc bảng giá CTV.

### Kiểm tra đã chạy
- `node --test test_stocktake.js`: 12 ca pass, gồm SKU chính xác, số 0, lỗi đơn vị, chi nhánh, quyền truy cập dữ liệu chuyển, dừng và không tự lưu.
- `node test_extension_version.js`, `node test_auth_context.js` và kiểm tra cú pháp các file mới/service worker pass.
- Đã đọc ánh xạ cột/editor/picker trên MISA shop; chưa chạy tự điền trọn lượt hoặc lưu/xử lý phiếu thật. Hướng dẫn tại `docs/stocktake-autofill.md`.

## [1.0.18] - 2026-12-15 (Asia/Ho_Chi_Minh)
### Thay đổi
- Dọn biến không dùng ở phần sidebar, giữ nguyên nghiệp vụ và bao gồm toàn bộ sửa lỗi đến 1.0.17.
- Xuất bản cài shop sạch theo allowlist runtime; không kèm test, demo, prompt/docs phát triển, file Excel cá nhân, dữ liệu request/response hoặc lịch sử Git.
- Giữ test và tài liệu ở bản nguồn để bảo trì, không xóa dữ liệu người dùng.
- Tăng version 1.0.17 → 1.0.18 cho đợt dọn code và bàn giao release.

### Kiểm tra đã chạy
- Chạy 28 suite Node: 27 pass; `test_invoice_logic.js` không chạy hết do thiếu fixture cũ `resp_thu_no.txt`.
- Builder xác minh 24 file runtime, cú pháp 16 file JavaScript, tài nguyên manifest/importScripts/HTML/CSS, ZIP và SHA-256 từng file.
- Không kèm file phát triển/mẫu API vào thư mục cài. Chưa kiểm tra trực tiếp trên máy shop.

## [1.0.17] - 2026-12-15 (Asia/Ho_Chi_Minh)
### Thay đổi
- Sửa checkbox lấy tiền hóa đơn đọc nhầm số lượng `1` cạnh Tổng tiền. Reader không dừng ở số đầu tiên của cụm nhãn mà đọc cột tiền ở hàng tổng; loại wrapper chứa badge/số lượng.
- Không nhận một ô số lượng đơn lẻ làm tiền khi không tìm được cột tổng. Không thay các khoản COD đã lưu trước đó tự động.
- Tăng version 1.0.16 → 1.0.17; chỉ sửa nguồn, không xuất release.

### Kiểm tra đã chạy
- `test_invoice_amount_checkbox.js`: thêm regression nhãn + số lượng trong wrapper không có class badge, tiền 2.700.000/1.450.000/2700000/0 ở cột kế tiếp và trường hợp chỉ có số lượng không có tiền đều pass.
- `test_extension_version.js`, `node --check content/invoice-amount.js` pass. Chưa kiểm tra trực tiếp trên DOM POS của shop.

## [1.0.16] - 2026-12-15 (Asia/Ho_Chi_Minh)
### Thay đổi
- Thêm checkbox “Lấy tiền hàng từ hóa đơn” tại ô tiền thu hộ: đọc tổng tiền của giỏ POS hiện tại hoặc snapshot MISA mới nhất của hồ sơ đang sửa, định dạng hàng nghìn và tính lại COD; giữ phí ship riêng.
- Bỏ tick giữ giá trị để chỉnh tay; sửa tiền thủ công hủy lựa chọn lấy từ hóa đơn và vô hiệu hóa kết quả đọc về muộn. Không đọc được thì giữ tiền đang nhập, không tự gán 0.
- Lưu nguồn tiền `goodsCodSource=invoice_total` khi dùng tùy chọn này. Không tự sửa hóa đơn hoặc khẳng định khách chưa trả trước.
- Tăng version 1.0.15 → 1.0.16; chỉ sửa nguồn, chưa xuất release.

### Kiểm tra đã chạy
- `test_invoice_amount_checkbox.js`, `test_optional_sender.js`, `test_complete_shipping_info_editor.js`, `test_extension_version.js` và `node --check` các JS thay đổi pass.
- Chưa kiểm tra nhận diện tổng tiền trên DOM POS thực tế của máy shop; nếu không nhận diện được, form giữ chế độ nhập tay và báo ngắn.

## [1.0.15] - 2026-12-15 (Asia/Ho_Chi_Minh)
### Thay đổi
- Sửa luồng tải chi tiết sau thanh toán: phản hồi có object nhưng thiếu RefID/dòng hàng không còn bị coi là đã sẵn sàng; kiểm tra nội dung trước khi lưu và thử đọc lại có giới hạn.
- Chuẩn hóa chi tiết object, mảng một phần tử hoặc envelope thành công; không tự gán RefID từ request cho dữ liệu trống, không chọn một hóa đơn trong mảng nhiều phần tử.
- Kiểm tra RefID/RefNo/chi nhánh ở luồng auto và khôi phục; giữ pending với mã hóa đơn, sender/receiver/COD nếu chi tiết chưa sẵn sàng. Request GET bỏ cache.
- Khi kiểm tra pending chưa rõ kết quả mà chưa tìm được hóa đơn, không xóa pending hoặc hướng dẫn thanh toán lại.
- Tăng version 1.0.14 → 1.0.15; chỉ sửa bản nguồn, không xuất release.

### Kiểm tra đã chạy
- `test_invoice_detail_readiness.js`: phản hồi null/rỗng/thiếu footer, wrappers, retry, sai identity, giữ pending và khôi phục COD/người nhận đều pass.
- 27 suite Node: 26 pass; `test_invoice_logic.js` vẫn thiếu fixture cũ `resp_thu_no.txt`. `node --check` các file runtime thay đổi pass.
- Chưa thu được response thực tế của lần lỗi trong ảnh; test tái hiện lỗ hổng kiểm tra readiness bằng mock, không khẳng định đã xác định mọi nguyên nhân phía MISA.

## [1.0.14] - 2026-12-15 (Asia/Ho_Chi_Minh)
### Thay đổi
- Dòng COD/Giao một phần và Sửa/Xóa nằm trên hai nút sidebar, trải toàn bộ chiều ngang của Kiểm tra trùng đơn + Giao SG thay vì bị bó trong cột Giao SG.
- Hai nút vẫn cùng hàng; dòng thông tin được cập nhật/xóa theo cấu hình giỏ như trước.
- Tăng version 1.0.13 → 1.0.14; chỉ sửa bản nguồn, không xuất release.

### Kiểm tra đã chạy
- `node --check content/content.js`, `test_extension_version.js`, `test_dom_simulation.js`, `test_optional_sender.js` pass. Chưa kiểm tra layout trực tiếp trên trình duyệt POS của shop.

## [1.0.13] - 2026-12-15 (Asia/Ho_Chi_Minh)
### Thay đổi
- Đặt Kiểm tra trùng đơn (F4) và Giao SG trong cùng một hàng phía trên nút thanh toán; chia chiều rộng, giảm padding/cỡ chữ để tiết kiệm chiều cao sidebar.
- Dùng chung container và tái gắn đúng vị trí khi POS render lại, giữ listener và các nút thanh toán/phím tắt hiện có.
- Tăng version 1.0.12 → 1.0.13; chỉ sửa bản nguồn, không xuất release.

### Kiểm tra đã chạy
- `node --check content/content.js`, `test_extension_version.js`, `test_dom_simulation.js` và `test_complete_shipping_info_editor.js` pass.
- Chưa kiểm tra trực tiếp layout trên trình duyệt POS của shop.

## [1.0.12] - 2026-12-15 (Asia/Ho_Chi_Minh)
### Thay đổi
- Cho phép CTV/người gửi null hoặc thiếu từng trường tên, SĐT, địa chỉ, CustomerID khi lưu Giao SG mới và sửa hồ sơ cũ.
- Bỏ chặn form vì thiếu thông tin CTV hoặc API tra khách đang tải/thất bại; thông tin lấy được vẫn giữ nguyên, không tạo ID hay mượn dữ liệu tài khoản khác.
- Checkbox người nhận là người gửi cho sao chép phần thông tin đang có; không bắt có CustomerID để sao chép tên/SĐT/địa chỉ. Không có thông tin để sao chép thì bỏ tick và vẫn có thể lưu người nhận riêng/null.
- Giữ validation tiền hàng/phí ship và các bước bàn giao/đối soát như cũ. Tăng version 1.0.11 → 1.0.12; chỉ cập nhật bản nguồn, chưa xuất release.

### Kiểm tra đã chạy
- `test_optional_sender.js`: domain/draft, record và backup/restore, handler lưu popup với sender null/thiếu dữ liệu/API lỗi/đang tải, sao chép sender thiếu ID đều pass.
- Chạy 26 suite Node: 25 pass; `test_invoice_logic.js` thiếu fixture cũ `resp_thu_no.txt`. `node --check` các file thay đổi pass. Chưa thao tác trên POS thật.

## [1.0.11] - 2026-12-15 (Asia/Ho_Chi_Minh)
### Thay đổi
- Sửa nhận diện ID khách/CTV đang chọn: đọc model của ô chọn khách trên POS qua cầu nối MAIN chỉ đọc, không phụ thuộc duy nhất vào việc bắt request Customer/get-list-by-customerid trước đó.
- Hỗ trợ model Vue 2/Vue 3, giữ kiểm tra tên đang chọn và từ chối model có nhiều ID mâu thuẫn; không tìm tùy ý theo danh sách/tên trùng.
- Sau có ID, đọc thông tin khách bằng API đã có; hỗ trợ response thiếu tên bằng tên từ model đã xác minh, không lấy thông tin khách trước đó.
- Kiểm tra lại identity/giỏ/chi nhánh sau tải; timeout, response muộn và đổi khách không điền nhầm dữ liệu.
- Giữ resolver phiên đăng nhập v1.0.10, không thêm ID cứng hoặc API ghi MISA. Tăng version 1.0.10 → 1.0.11.

### Kiểm tra đã chạy
- `test_selected_customer_context.js`: model Vue2/Vue3, model scalar ID, giỏ đã có khách không phát request mới, API thiếu tên, đổi khách trùng tên lúc tải, bridge cùng origin và ambiguity đều pass.
- 25 suite Node: 24 pass; một suite cũ thiếu fixture `resp_thu_no.txt`. Kiểm tra JS/dependency/ZIP qua công cụ đóng gói.
- Chưa xác minh model thực tế trên trình duyệt máy shop; các test model là mô phỏng, không phải bằng chứng đã chạy trên mọi bản MISA.

## [1.0.10] - 2026-12-15 (Asia/Ho_Chi_Minh)
### Thay đổi
- Bỏ ID chi nhánh, ID người dùng và tên STAFF01 cố định khỏi luồng đọc phiên MISA.
- Thêm resolver theo hostname công ty, hỗ trợ localStorage/sessionStorage, khóa khác hoa/thường và thông tin user dạng JSON; không ghép token phiên mới với dữ liệu tài khoản khác.
- Nhận diện metadata chi nhánh/người dùng/backend từ request fetch/XHR cùng origin của POS; không chuyển token/cookie qua postMessage, không lưu credential vào extension storage.
- Đổi tài khoản/token hoặc đăng xuất làm hết hiệu lực metadata đã nhận diện; thiếu phiên thì dừng request và báo hướng dẫn thay vì dùng ID dự phòng.
- Tăng phiên bản từ 1.0.9 lên 1.0.10, xuất lại bản cài sạch.

### Kiểm tra đã chạy
- `test_auth_context.js`: tài khoản máy shop, session-only, user JSON, thiếu context, đổi phiên và interceptor fetch/XHR không bridge credential đều pass.
- Chạy 24 suite Node: 23 pass; `test_invoice_logic.js` vẫn thiếu fixture cũ `resp_thu_no.txt` (không phải lỗi mới).
- Kiểm tra cú pháp và phụ thuộc runtime/ZIP bằng công cụ đóng gói; chưa thao tác trên trình duyệt máy shop thật.

## [1.0.9] - 2026-12-15 (Asia/Ho_Chi_Minh)
### Thay đổi
- Thêm công cụ đóng gói bản cài sạch cho máy shop bằng danh sách thư mục runtime cho phép; không kèm .git, tài liệu phát triển, test, demo, mẫu API hoặc Excel cá nhân.
- Kiểm tra tài nguyên manifest, importScripts, HTML/CSS và cú pháp JavaScript; xuất ZIP, hướng dẫn cài và SHA-256 để kiểm tra file.
- Không thay đổi nghiệp vụ hoặc xóa dữ liệu phát triển. Tăng phiên bản từ 1.0.8 lên 1.0.9.

### Kiểm tra đã chạy
- Rà phụ thuộc runtime; 22/23 bộ test Node pass trước đóng gói. `test_invoice_logic.js` không chạy hết vì thiếu fixture `resp_thu_no.txt` đã có từ trước.
- Kết quả kiểm tra bản đóng gói được ghi trong `KIEM-TRA.json` cạnh thư mục cài đặt.

## [1.0.8] - 2026-12-15 (Asia/Ho_Chi_Minh)
### Thay đổi
- Cải tiến luồng **Cập nhật từ MISA** cho trường hợp **đổi hàng sau khi giao** ([domain.js](file:///d:/FPT/project/support_cobodenim/toolCalcCTV/partial-delivery/domain.js), [store.js](file:///d:/FPT/project/support_cobodenim/toolCalcCTV/partial-delivery/store.js), [misa-adapter.js](file:///d:/FPT/project/support_cobodenim/toolCalcCTV/partial-delivery/misa-adapter.js), [ui.js](file:///d:/FPT/project/support_cobodenim/toolCalcCTV/partial-delivery/ui.js), [service-worker.js](file:///d:/FPT/project/support_cobodenim/toolCalcCTV/service-worker.js), [content.js](file:///d:/FPT/project/support_cobodenim/toolCalcCTV/content/content.js)):
  - Thêm `cache: 'no-store'` cho `fetchInvoiceDetailFromMisa` và `readInvoiceDetailSafe` để tránh đọc cache cũ khi vừa sửa hóa đơn trên MISA.
  - Đưa thẻ **Sản phẩm hiện tại trên MISA** lên vị trí nổi bật phía trên bảng đối soát trong màn hình **Chi tiết**; bảng đối soát đổi tiêu đề rõ thành **Hàng đã bàn giao shipper / Đối soát**.
  - Thêm `Domain.computeMisaSnapshotDiff` đối chiếu chính xác theo `lineId` (`RefDetailID`), hiển thị rõ các dòng **Bỏ khỏi MISA**, **Món mới trên MISA**, và **Đổi SL** (không gộp SKU bỏ size, không gán nhãn "Chưa bàn giao bổ sung").
  - Thêm thao tác tùy chọn **Ghi nhận shop tự xử lý đổi hàng** (`Domain.markShopHandledExchange`, `Store.markShopHandledExchange`, `PD_MARK_SHOP_EXCHANGE`) kèm ghi chú/người thao tác/thời gian, không tự tăng `receivedQty`/`restockedQty`/`acceptedQty`, không tạo ca bàn giao hay mở lại ca đã đóng.
- Tăng phiên bản `manifest.json` từ `1.0.7` → `1.0.8`.

### Kiểm tra đã chạy
- `test_refresh_products_after_exchange.js`, `node --check`, và chạy hồi quy toàn bộ 22 bộ kiểm thử Node.

## [1.0.7] - 2026-12-15 (Asia/Ho_Chi_Minh)
### Thay đổi
- Thêm quy tắc **Đóng ca giao trước khi bàn giao ca mới** (`Domain.evaluateDeliveryShiftState`, `Domain.completeDeliveryShift`, `Store.closeDeliveryShift`, action `PD_CLOSE_DELIVERY_SHIFT`):
  - Chặn `handoverBatch` ngay trong cùng `readwrite` transaction (mã lỗi `PREVIOUS_DELIVERY_SHIFT_OPEN`) nếu còn ca giao `open`, batch cũ thiếu status còn đơn chưa báo KQ, hoặc đơn `handed_over` thiếu batch còn chưa báo KQ (không chặn chi nhánh khác; idempotent replay cùng `operationId` vẫn hoạt động trước guard; tự chuẩn hóa `voided` nếu ca chỉ còn đơn hủy/hoàn tác).
  - Bổ sung card **Ca giao đang mở** trong tab **Đang giao** (hiển thị ngay cả khi số đơn đang giao về 0 sau khi báo đủ KQ) với danh sách đơn thiếu KQ và nút **Xác nhận hoàn thành ca**; đóng ca không tự nhận hoàn/nhập kho các đơn **Chờ trả hàng** và không thay đổi snapshot COD báo cáo.
  - Cập nhật `exportBackup` / `importBackup` lưu & khôi phục `handoverBatches` cùng trạng thái ca.
  - Cải tiến `Store.createMemoryStorageEngine()` tuần tự hóa transaction để mô phỏng đúng IndexedDB trong test race liên tab.
- Giao diện phụ: làm nổi bật ô nhập **Số điện thoại người nhận** (`#pd-sg-rec-tel`) và bật cuộn dọc `#menuScroll` trên màn hình nhỏ.
- Tăng phiên bản `manifest.json` từ `1.0.6` → `1.0.7`.

### Kiểm tra đã chạy
- `test_close_delivery_shift.js`, `node --check`, và chạy hồi quy toàn bộ các bộ kiểm thử Node.

## [1.0.6] - 2026-12-15 (Asia/Ho_Chi_Minh)
### Thay đổi
- Mở rộng form **Bổ sung giao SG** / **Sửa giao SG** (`openShippingModal` chế độ `record`) dùng chung component/validation với form Giao SG tạo mới: cho phép sửa đầy đủ người nhận (3 cấp trước sáp nhập 07/2025, text lịch sử, nhập tay hoặc để trống), checkbox "Người nhận là CTV/người gửi" lấy đúng CTV của hóa đơn qua `resolveRecordSender` (không lấy nhầm CTV đang chọn trên POS), tiền hàng cần thu hộ + phí ship (preview tổng COD, cho phép lưu chưa khai báo COD nếu cả hai trống, chặn thiếu 1 khoản, giữ mode thu phí lịch sử khi chỉ sửa người nhận), checkbox "Giao 1 phần" + số lượng/tên hàng dự kiến hoàn về, ghi chú giao hàng và lý do sửa (1 ký tự hợp lệ).
- Lưu cục bộ qua `Domain.updateRecordShippingInfo` + `Store.updateShippingInfo` (`PD_UPDATE_SHIPPING_INFO`) với `expectedRevision`, `operationId` idempotency, audit log before/after, giữ nguyên snapshot COD trong đợt bàn giao, không gọi API sửa hóa đơn MISA.
- Tăng phiên bản `manifest.json` từ `1.0.5` → `1.0.6`.

### Kiểm tra đã chạy
- `test_complete_shipping_info_editor.js`, `node --check`, và chạy hồi quy toàn bộ bộ kiểm thử Node.

## [1.0.5] - 2026-12-15 (Asia/Ho_Chi_Minh)
### Thay đổi
- Nâng cấp bảng **Thêm hóa đơn vào Giao SG** lên 6 cột (`Số HĐ | Thời gian | Khách hàng | Giá hóa đơn | Trạng thái MISA | Thao tác`).
- Bấm **Số HĐ** mở popup xem chi tiết sản phẩm MISA (`giao_sg_invoice_lookup` context, hoạt động ngay trên trang POS/Giao SG mà không ảnh hưởng guard Thu/Chi cũ, đóng/Escape chỉ đóng popup chi tiết và giữ nguyên ngày/trang/danh sách).
- Tải bổ sung thông tin **Khách hàng** (`CustomerName` + SĐT giữ số 0 đầu) qua hàng đợi giới hạn đồng thời (4 luồng), cache theo `company + branch + RefID + TTL`, dùng chung promise với click xem chi tiết, phân biệt `Đang tải…`, `Khách lẻ` (tên trống), và `Chưa tải được` (lỗi mạng/API).
- Tăng phiên bản `manifest.json` từ `1.0.4` → `1.0.5`.

### Kiểm tra đã chạy
- `test_invoice_list_detail_customer.js`, `node --check`, và chạy hồi quy toàn bộ bộ kiểm thử Node.

## [1.0.4] - 2026-12-15 (Asia/Ho_Chi_Minh)
### Thay đổi
- Bỏ bước và tab **Chờ nhập kho** (shop tự nhập kho trên MISA); đơn tự hoàn tất ngay khi có đủ kết quả giao và nhận đủ hàng hoàn (`receivedQty === returnExpectedQty`), không chặn bởi `restockedQty`.
- Thay bằng tab **Tổng đơn giao** (bảng 3 cột: `Ngày giao` | `Tổng số đơn` | `Tổng tiền`, nhóm theo ngày bàn giao `Asia/Ho_Chi_Minh`, dùng COD snapshot lúc bàn giao, loại trừ đơn đã hủy).
- Hiển thị **Tên sản phẩm** in đậm dòng trên, **SKU đầy đủ** nhỏ dòng dưới ở các bảng sản phẩm (giữ nguyên size/màu).
- Tăng phiên bản `manifest.json` từ `1.0.3` → `1.0.4`.

### Kiểm tra đã chạy
- `test_delivery_summary_and_no_restock.js` và chạy hồi quy toàn bộ bộ kiểm thử Node + `node --check`.

## [1.0.3] - 2026-12-15 (Asia/Ho_Chi_Minh)
### Thay đổi
- Thêm chức năng **Hủy Giao SG** trong màn hình **Chi tiết** đơn (`#pd-cancel-giao-sg-btn`), cho phép hủy theo dõi Giao SG cục bộ (có nhập lý do, không chạm hóa đơn MISA), chuyển đơn sang tab **Đã hủy** và cập nhật ngay huy hiệu menu.
- Tăng phiên bản `manifest.json` từ `1.0.2` → `1.0.3`.

### Kiểm tra đã chạy
- Kiểm thử `test_cancel_terminal.js` (bổ sung test hủy Giao SG cục bộ), `test_extension_version.js`, và toàn bộ bộ kiểm thử Node + `node --check`.

## [1.0.2] - 2026-12-15 (Asia/Ho_Chi_Minh)
### Thay đổi
- Nâng cấp màn hình **Thêm hóa đơn vào Giao SG**: hiển thị danh sách hóa đơn theo ngày (`Hôm nay`, `Hôm qua`, chọn ngày cụ thể, `Tải lại`) theo lịch `Asia/Ho_Chi_Minh` (`+07:00`), hỗ trợ phân trang `Tải thêm` khi `> 100` hóa đơn, chống race khi đổi ngày nhanh.
- Giữ độc lập ô **Tìm theo mã trên MISA** (hỗ trợ tìm ngoài ngày đang xem), đánh dấu **Đã thêm** / **Đã hủy**, không giả `TotalAmount` là `COD`, mặc định đơn mới vào **Chờ bàn giao**.
- Tăng phiên bản `manifest.json` từ `1.0.1` → `1.0.2`.

### Kiểm tra đã chạy
- `test_add_invoice_date_picker.js`: kiểm tra ngày `+07:00` qua đầu tháng/năm & nửa đêm, body `SaInvoice/pagging`, phân trang `0/15/>100`, chống race, thêm đơn & chặn đơn hủy/trùng, không gọi mutation.
- Chạy hồi quy toàn bộ bộ kiểm thử Node và `node --check`.

## [1.0.1] - 2026-12-15 (Asia/Ho_Chi_Minh)
### Thay đổi
- Tăng phiên bản `manifest.json` từ `1.0.0` lên `1.0.1`.
- Hiển thị phiên bản động từ `chrome.runtime.getManifest().version` (`Giao SG · v1.0.1 — X chờ bàn giao · Y đang giao`) ở header bảng quản lý **Giao SG** và ở popup quản lý extension (`popup/popup.html`), giữ fallback `Demo` khi chạy ngoài extension.
- Thêm quy tắc quản lý phiên bản vào `AGENTS.md` phạm vi repo.

### Kiểm tra đã chạy
- Kiểm tra JSON `manifest.json`, định dạng version MV3 hợp lệ và tăng từ `1.0.0` → `1.0.1`.
- Kiểm thử đọc động `chrome.runtime.getManifest().version` và fallback `Demo` trong `test_extension_version.js`, cùng bộ kiểm thử UI liên quan.
