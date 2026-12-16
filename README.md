# Hướng dẫn Cài đặt & Sử dụng Extension: Tra Cứu & Sửa Giá CTV POS

## Bản cài sạch cho máy shop

Từ v1.0.16, tick “Lấy tiền hàng từ hóa đơn” để điền tổng tiền hóa đơn vào tiền hàng thu hộ; phí ship vẫn nhập riêng. Bỏ tick hoặc gõ lại tiền để dùng số khác (ví dụ khách đã trả trước). Với hồ sơ cũ, tùy chọn dùng snapshot hóa đơn mới nhất đã tải; có thể “Cập nhật từ MISA” trước nếu vừa sửa hóa đơn. Không lấy được tổng tiền trên POS thì nhập tay như trước.

Từ v1.0.15, nếu MISA báo thanh toán thành công nhưng chi tiết chưa đọc đủ, extension giữ hồ sơ chờ và thử đọc lại trước khi lưu. Sau Reload extension và F5 POS, các cảnh báo cũ có thể dùng “Thử lưu lại” để đọc đúng hóa đơn và khôi phục thông tin giao SG. Không thanh toán lần nữa chỉ vì chưa lưu được theo dõi; nếu chưa tìm thấy chi tiết, thông tin chờ vẫn được giữ.

Từ v1.0.12, thông tin CTV/người gửi là tùy chọn: có thể trống toàn bộ hoặc thiếu tên/SĐT/địa chỉ/ID khách. Giao SG vẫn lưu được khi chưa có khách trên POS hoặc chưa tải được thông tin người gửi; tiền hàng và phí ship vẫn theo kiểm tra hiện có. Nếu tick người nhận là người gửi, chỉ sao chép phần thông tin thực sự có, không tự gán thông tin người khác. Đợt này chỉ sửa trong bản nguồn, chưa xuất release mới.

Từ v1.0.11, Giao SG có thể đọc ID khách đang được chọn từ model của ô chọn khách POS, sau đó gọi API lấy thông tin; không cần khách phải phát sinh request mới sau mỗi lần reload. Nếu MISA đổi cấu trúc model hoặc có nhiều identity mâu thuẫn, extension không tự chọn một khách theo tên: hãy bấm tên khách trên POS để MISA đọc chi tiết, rồi mở lại Giao SG. Bản này vẫn cần kiểm tra trên phiên POS thực tế của shop.

Từ v1.0.10, extension lấy chi nhánh/người thao tác từ phiên đăng nhập và request MISA trên chính máy đang dùng, không dùng ID tài khoản máy phát triển làm dự phòng. Sau Reload extension và F5 POS, đăng nhập MISA rồi mở danh sách hóa đơn để extension nhận diện phiên. Nếu báo chưa đọc được phiên, không nhập token hay ID thủ công; mở lại trang MISA/đăng nhập và thử lại. Dữ liệu phiên chỉ được đọc trong bộ nhớ, không đưa token/cookie vào bản sao lưu hoặc cầu nối postMessage.

Chạy `python tools/package_shop.py` tại repo để tạo `../shop-release-v<version>/` gồm thư mục extension, ZIP, hướng dẫn cài và báo cáo kiểm tra. Công cụ chỉ đưa các file runtime được phép vào bản cài; giữ test, docs, demo và dữ liệu người dùng tại nguồn phát triển. Không chép nguyên repo sang máy shop.

Giải nén ZIP vào một thư mục cố định, chọn **Load unpacked** đúng thư mục `toolCalcCTV` có `manifest.json`. Khi cập nhật extension đã cài, sao lưu dữ liệu trước, giữ thư mục cài cũ và dùng **Reload**; không gỡ extension để cập nhật. Dữ liệu trên browser profile máy phát triển không tự chuyển sang máy shop: dùng chức năng xuất/nhập có sẵn để chuyển bảng giá CTV và hồ sơ Giao SG nếu cần. Chi tiết trong `HUONG-DAN-CAI-DAT.txt` của bản phát hành.

Extension Manifest V3 hỗ trợ tự động hiển thị và cập nhật nhanh giá Cộng Tác Viên (CTV) trực tiếp trên giao diện bán hàng POS (như Sapo POS).

---

## 🚀 1. Hướng dẫn Cài đặt Extension vào Trình duyệt (Chrome / Cốc Cốc / Edge)

1. Mở trình duyệt Chrome hoặc Cốc Cốc, truy cập đường dẫn:
   ```
   chrome://extensions/
   ```
2. Bật công tắc **Developer mode (Chế độ dành cho nhà phát triển)** ở góc trên bên phải.
3. Bấm vào nút **Load unpacked (Tải tiện ích đã giải nén)** ở góc trên bên trái.
4. Chọn thư mục dự án:
   ```
   d:\FPT\project\toolCalcCTV
   ```
5. Tiện ích **"Tra Cứu & Sửa Nhanh Giá CTV POS"** sẽ xuất hiện trên thanh công cụ của trình duyệt.

---

## 🎯 2. Cách Extension Hoạt động

### A. Tự động nhận diện Mã (Mã + Màu, bỏ Size)
- Khi bạn thêm sản phẩm vào đơn (ví dụ mã `DCC01-DE-L`), extension sẽ tự động nhận diện phần **Mã + Màu** là `DCC01-DE` (bỏ size `L`).
- Nhờ vậy, tất cả các size khác như `DCC01-DE-S`, `DCC01-DE-M`, `DCC01-DE-XL` đều **tự động dùng chung giá CTV của mã `DCC01-DE`**.

### B. Hiển thị & Sửa giá trực tiếp trên màn hình POS
1. **Sản phẩm chưa có giá CTV**:
   - Dưới đơn giá sẽ hiện: `CTV: 0 đ` (viền nét đứt màu cam).
   - Click chuột trực tiếp vào số `0` ➔ ô nhập giá sẽ mở ra ngay tại dòng đó ➔ gõ số tiền (VD: `350k` hoặc `350000`) ➔ bấm **`Enter`**.
   - Giá được lưu ngay lập tức và các dòng sản phẩm cùng mã sẽ tự động cập nhật theo.
2. **Sản phẩm đã có giá**:
   - Hiện giá bình thường (VD: `CTV: 350.000 đ`).
3. **Cần cập nhật giá mới**:
   - Click chuột trực tiếp vào số tiền `350.000 đ` ➔ gõ giá mới ➔ bấm **`Enter`** để lưu.
4. **Thanh tổng kết nổi ở góc phải dưới**:
   - Tự động cộng tổng tiền đơn bán POS, tổng tiền CTV và số tiền chênh lệch (lợi nhuận / hoa hồng). Có thể ấn nút thu gọn nếu muốn.

---

## 📊 3. Hỗ trợ Nhập / Xuất bằng File Excel (.xlsx, .xls)

Bấm vào biểu tượng Extension trên thanh công cụ để mở giao diện quản trị:

1. **📥 Nhập File Excel**:
   - Bấm nút **"Nhập File Excel"** và chọn file Excel (`.xlsx` hoặc `.xls`) của bạn.
   - Tự động nhận diện cột Mã/SKU và cột Giá CTV.
   - Tự động lọc bỏ size khi nạp.
2. **📤 Xuất Excel**:
   - Bấm nút **"Xuất Excel"** để tải toàn bộ bảng giá CTV hiện tại về máy tính dưới dạng file `.xlsx`.
3. **📄 File Mẫu**:
   - Tải file Excel mẫu chuẩn 2 cột để tiện điền dữ liệu.
4. **🔍 Tìm kiếm & Thêm/Xóa mã thủ công**:
   - Tra cứu nhanh mã sản phẩm và sửa/xóa từng mã nếu cần.

---

## 🧪 4. Trang Thử nghiệm Demo
Bạn có thể mở trực tiếp file `demo/sapo_pos_demo.html` trên trình duyệt để trải nghiệm thử giao diện mô phỏng Sapo POS và thao tác click sửa giá.

---

## 📦 5. Chức năng "Giao SG" (Theo dõi giao nội thành & Giao 1 phần — MVP Cục bộ)

### Giới hạn quan trọng
- **Dữ liệu trên máy này**: Toàn bộ hồ sơ và lịch sử "Giao 1 phần" được lưu cục bộ trong IndexedDB của **trình duyệt/profile hiện tại**, chưa đồng bộ giữa nhiều máy khác nhau. Xóa profile hoặc gỡ extension sẽ mất dữ liệu nếu chưa sao lưu.
- **Auto-capture thanh toán POS**: Đã nối tự động với endpoint `POST /salecloud/uploadg1/SAInvoice/save-sync` trên `cobedenim.mshopkeeper.vn` (đã kiểm thử mô phỏng theo mẫu thực tế; chưa quan sát chạy trực tiếp trên đơn thật). Các trường hợp `uploadg2`, batch nhiều hóa đơn cùng lúc, hoặc lỗi mạng/chi tiết vẫn có nút **+ Thêm từ hóa đơn** và banner khôi phục để xử lý thủ công an toàn.

### Cách sử dụng
1. **Reload Extension sau khi cập nhật**:
   - Vào `chrome://extensions/`, bấm biểu tượng **Reload (Tải lại)** trên thẻ extension, sau đó tải lại tab `cobedenim.mshopkeeper.vn` (`F5`).
2. **Nhập thông tin Giao SG khi lên đơn**:
   - Chọn khách hàng/CTV trên POS (làm **Người gửi** tự động — không cần nhập tay).
   - Ở sidebar thanh toán gần nút `Thu tiền (F9)`, bấm nút **Giao SG** để mở form nhập:
     - **Người nhận**: Tên, SĐT, Tỉnh/TP → Quận/Huyện → Phường/Xã (theo danh mục trước sáp nhập 07/2025, có tìm không dấu), Số nhà/tên đường, Ghi chú.
     - **Phí ship & Thu hộ**: Nhập `Tiền hàng cần thu hộ (VND)` và `Phí ship (VND)` (tự định dạng `60.000`, `1.000.000`). **Quy ước tổng COD = Tiền hàng + Phí ship**.
     - **Giao hàng**: Tick `[ ] Giao 1 phần` nếu cần theo dõi hoàn/trả từng món (khi tick có thêm 2 ô tùy chọn **Số lượng hàng dự kiến hoàn về** và **Tên món hàng dự kiến hoàn về** để ghi chú dự kiến; bỏ tick vẫn lưu và theo dõi đơn giao đủ bình thường).
   - **Bàn giao shipper theo đợt**: Mở bảng **Giao SG** (mặc định mở tab **Chờ bàn giao**) → tick chọn các đơn ngay ở cột **Thao tác** (hoặc **Chọn tất cả** trong danh sách đang hiển thị) → bấm **Bàn giao shipper (N)** → kiểm tra tóm tắt số HĐ/tổng món/COD đã biết và bấm **Xác nhận shipper đã nhận** (các đơn mới phát sinh sau đó sẽ tự nằm ở đợt tiếp theo). Khi hoàn tất sẽ có thông báo kèm nút **Xem Đang giao**. Nếu chọn nhầm khi chưa cập nhật kết quả giao/trả, mở **Chi tiết** → **Hoàn tác bàn giao**.
   - Bấm **Lưu giao SG**, rồi bấm `Thu tiền (F9)`. Muốn chỉnh lại trước khi thu tiền, bấm nút **Sửa** cạnh dòng tóm tắt; đóng popup (`Đóng`/`Escape`) sẽ hủy các thay đổi chưa lưu nhưng vẫn giữ cấu hình đã lưu của đơn. Mở **Quản lý** hoặc menu 9 chấm → **Giao SG** để xem danh sách (huy hiệu tự giảm khi đơn hủy/hoàn tất và ẩn khi còn 0).
3. **Thêm hóa đơn vào Giao SG & Cập nhật kết quả từ Zalo shipper**:
   - Bấm **+ Thêm từ hóa đơn** để mở danh sách hóa đơn theo ngày (`Hôm nay`, `Hôm qua`, chọn ngày cụ thể theo giờ Việt Nam `+07:00`, hỗ trợ `Tải thêm` khi có `> 100` đơn) hoặc dùng ô **Tìm theo mã trên MISA** để tìm chính xác theo `RefNo`/`RefID` (kể cả ngoài ngày đang xem).
   - Bấm trực tiếp vào **Số HĐ** để xem chi tiết sản phẩm/khách hàng/thanh toán trên hóa đơn MISA; cột **Khách hàng** hiển thị tên khách (`CustomerName` + SĐT) tách biệt với thu ngân. Sau đó bấm **Thêm vào Giao SG**. Đơn đã thêm hiện **Đã thêm**; đơn đã hủy trên MISA không cho thêm. Đơn mới mặc định vào **Chờ bàn giao** (không tự gán `COD` bằng giá hóa đơn).
   - Mở **Chi tiết** đơn, nhập số lượng **Khách nhận** và **Cần trả** cho từng dòng (giữ nguyên từng size và từng dòng riêng biệt), hoặc bấm **Khách nhận toàn bộ** nếu khách lấy hết.
4. **Nhận hàng nhiều đơn (khi shipper mang hàng về)**:
   - Bấm **Nhận hàng nhiều đơn**, nhập số lượng thực nhận từng dòng (mặc định là `0`), rồi bấm **Xác nhận nhận hàng**. Phần thiếu vẫn tiếp tục nằm ở `Chờ trả hàng`.
5. **Tổng đơn giao (thống kê theo ngày bàn giao)**:
   - Mở tab **Tổng đơn giao** để xem bảng 3 cột `Ngày giao | Tổng số đơn | Tổng tiền` (nhóm theo ngày bàn giao shipper giờ Việt Nam `+07:00`, không gồm đơn đã hủy, chỉ tính từ dữ liệu cục bộ trên máy này).
   - Shop tự nhập kho thủ công trên MISA; sau khi xác nhận nhận đủ hàng ở **Chờ trả hàng**, đơn tự chuyển sang **Hoàn tất** mà không cần bước xác nhận nhập kho trong extension.
6. **Xử lý hóa đơn bị hủy trên MISA**:
   - **Đơn vị hủy**: Khi MISA xác nhận hủy thành công trên `uploadg1`, hồ sơ đang theo dõi tự động chuyển sang **Đã hủy** và kết thúc.
   - **Cập nhật từ MISA (chỉ đọc)**: Người dùng sửa/thêm/xóa sản phẩm trực tiếp trên giao diện MISA, sau đó vào **Chi tiết** đơn trong extension bấm **Cập nhật từ MISA** một lần để tải lại bản mới nhất (`SAInvoice/getdetail` hoặc tra chính xác theo số HĐ + chi nhánh). Nếu hóa đơn trên MISA đã hủy (`PaymentStatus = 4` trên `SAInvoice/getdetail`), extension tự động chuyển đơn sang **Đã hủy** ngay lập tức ở mọi trạng thái mà không cần xác nhận thêm, giữ nguyên lịch sử và giảm huy hiệu menu. Với đơn còn hiệu lực, extension **không** ghi sửa hóa đơn lên MISA, giữ nguyên `COD` giao hàng riêng với `Giá HĐ MISA`, và bảo toàn số lượng đã bàn giao gốc (`sentQty`), lô bàn giao và nghĩa vụ hàng trả.
7. **Sao lưu & Khôi phục**:
   - Bấm **Sao lưu / CSV** → **Xuất Backup JSON** định kỳ để lưu trữ an toàn. Có thể xuất CSV bảng chờ để đối soát.
7. **Thử nghiệm với dữ liệu giả (không tạo đơn thật)**:
   - Mở `demo/giao_1_phan_demo.html` trực tiếp trên trình duyệt để thử toàn bộ quy trình với dữ liệu giả.
