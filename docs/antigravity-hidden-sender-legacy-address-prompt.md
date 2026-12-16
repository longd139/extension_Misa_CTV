# Prompt: ẩn người gửi, chọn địa chỉ người nhận trước sáp nhập

Ngày 15/12/2026. Yêu cầu mới thay thế UI chọn nguồn người gửi trong các prompt trước.

Nguồn API: https://provinces.open-api.vn/ ghi rõ `/api/v1/` trước sáp nhập 07/2025,
`/api/v2/` sau sáp nhập. Đã gọi thử ba endpoint v1 bên dưới đều HTTP 200; danh sách tỉnh có 63 phần tử.

```text
Tiếp tục nâng cấp extension tại D:\FPT\project\support_cobodenim\toolCalcCTV.
Đọc AGENTS.md nếu có, git status/diff, implementation-notes, code thật trước khi sửa.
Không ghi đè thay đổi người dùng, không tự commit/push, không tạo đơn MISA thật để test.

YÊU CẦU ĐÃ CHỐT
1. Người gửi LUÔN lấy từ CTV/khách đang được chọn trên POS. Ẩn toàn bộ section người gửi:
   bỏ input, nút chọn CTV/shop/nhập tay/lưu mẫu shop. Không bắt người dùng bấm lấy thông tin.
2. Người nhận nhập riêng tên/SĐT, số nhà + tên đường và chọn Tỉnh/TP → Quận/Huyện → Phường/Xã.
3. Dùng dữ liệu địa giới TRƯỚC sáp nhập 07/2025, có cấp quận/huyện, không dùng dữ liệu mới hai cấp.
4. Giữ nguyên lựa chọn phí ship/COD, Có/Không giao một phần, auto capture và xử lý hủy hiện tại.

A. NGƯỜI GỬI TỰ ĐỘNG, KHÔNG HIỂN THỊ FORM
- Khi mở Giao SG, resolve đúng khách đang chọn bằng cơ chế identity/API đã triển khai.
- API đã xác minh: GET /salecloud/backendg1/api/v1/Customer/get-list-by-customerid
  với CustomerID/BranchID động; Data.CustomerID, CustomerName, CustomerTel, Address.
  Khách thiếu thông tin có thể không có CustomerName/CustomerTel hoặc Address rỗng.
- Không hardcode ID/token, không match tên để chọn một khách bất kỳ, không lấy cache khách trước.
- Giữ sender snapshot trong state/pending/record/backup; chỉ ẩn UI, không bỏ dữ liệu sender.
- Loading không chặn nhập người nhận. Không cho lưu khi sender identity chưa xác minh;
  báo “Chưa chọn khách/CTV trên POS” hoặc lỗi tải và có Thử lại, không mở lại form nhập sender.
- Nếu thiếu trường sender bắt buộc, báo ngắn đúng trường: “CTV trên POS thiếu SĐT/địa chỉ.
  Vui lòng bổ sung thông tin khách trên MISA rồi thử lại.” Không điền giả/giữ dữ liệu khách cũ.
- Đổi CTV hoặc giỏ khi popup đang mở: invalidate kết quả cũ và resolve lại, không ghi đè người nhận;
  nếu không xác định được giỏ/customer hiện tại thì dừng lưu và đề nghị mở lại form.
- Trước Lưu giao SG xác nhận context vẫn đúng customerId/branch/draft. Response về muộn sau khi
  đổi khách hoặc đóng popup bị bỏ qua; submit trong lúc loading bị chặn với thông báo phù hợp.
- Sau lưu, snapshot cố định theo intent; đổi khách POS không âm thầm sửa hồ sơ đã tạo.

B. API ĐỊA CHỈ CŨ — ĐÃ XÁC MINH ENDPOINT
Nguồn và tài liệu: https://provinces.open-api.vn/
Base bắt buộc: https://provinces.open-api.vn/api/v1/
  GET /api/v1/                       danh sách tỉnh/thành (đã kiểm tra 63 phần tử)
  GET /api/v1/p/{provinceCode}?depth=2  tỉnh và districts
  GET /api/v1/d/{districtCode}?depth=2  huyện và wards
Đã gọi thử /p/79?depth=2 và /d/760?depth=2 đều HTTP 200.
79 là TP.HCM theo danh mục cũ; không hardcode toàn bộ quận/phường hoặc danh sách kiểm thử giả.
Không dùng /api/v2/, không dùng base không version, không tự chuyển địa chỉ sang danh mục mới.
Không tải toàn quốc depth=3 (nhà cung cấp đề nghị không lạm dụng).

- Tạo address-provider riêng: fetch tỉnh 1 lần, huyện theo tỉnh, xã theo huyện; cache/version
  theo nguồn legacy v1 + parentCode, có timeout/retry hữu hạn và validate schema/quan hệ cha-con.
- Request tới dịch vụ địa chỉ chỉ có mã địa giới, credentials omit; tuyệt đối không gửi token MISA,
  tên/SĐT/người nhận/địa chỉ nhà hoặc header dùng chung từ API MISA.
- Nếu CORS trang MISA cản fetch thì dùng service worker và host permission đúng domain cần thiết;
  không thêm quyền rộng hơn hoặc gửi auth MISA. Manifest hiện có quyền rộng không có nghĩa
  content script chắc chắn vượt được CORS; phải kiểm tra cách fetch phù hợp MV3.
- API lỗi: dùng cache nếu có; nếu chưa có dữ liệu thì hiện thử lại hoặc cho chế độ địa chỉ nhập tay
  ghi source/manual rõ ràng, không làm mất tên/SĐT/đường đã gõ. Không giả dropdown đã load.

C. UI NGƯỜI NHẬN
- Nhóm đầu tiên của popup là “Người nhận”: Tên, SĐT, Tỉnh/TP, Quận/Huyện,
  Phường/Xã, Số nhà/tên đường, Ghi chú giao hàng.
- Select tìm kiếm/lọc được tiếng Việt, gõ không dấu; danh sách phường lọc trong đúng huyện.
- Với cấu hình mới, có thể gợi ý sẵn TP.HCM cũ (79) vì Giao SG; không ghi đè tỉnh của đơn đã lưu
  hoặc khóa không cho chọn tỉnh khác. Huyện/xã mặc định chưa chọn, không tự chọn dòng đầu.
- Đổi tỉnh reset huyện+xã; đổi huyện reset xã. Disable/loading cấp con khi chưa có cấp cha.
  Abort/request sequence chống response cũ ghi đè khi người dùng đổi lựa chọn nhanh.
- Dòng mô tả đơn giản: “Địa chỉ theo danh mục trước sáp nhập 07/2025”. Không đưa endpoint/version
  kỹ thuật vào nội dung form cho nhân viên.
- Preview địa chỉ đầy đủ theo thứ tự: số nhà/đường, phường/xã, quận/huyện, tỉnh/thành.
- Lưu mã và tên ba cấp, streetAddress, fullAddress, addressSource và datasetVersion legacy_pre_2025_07.
  Giữ recipient.address = fullAddress để tương thích màn hình/CSV hiện có.
- Validate đủ tên/SĐT/số nhà đường và 3 cấp trong chế độ dropdown; xác minh quan hệ cha-con.
  Chế độ nhập tay khi API lỗi phải thể hiện rõ và validate fullAddress, không tạo mã địa giới giả.
- Cấu hình/record cũ chỉ có recipient.address: hiện nguyên địa chỉ cũ; không tự suy các mã theo
  substring hoặc cắt chuỗi. Có chế độ “Địa chỉ đã lưu” cho tiếp tục dùng, hoặc chuyển sang chọn
  lại địa giới khi người dùng chủ động, không mất dữ liệu cũ và không ép mọi đơn cũ nhập lại.

D. PERSISTENCE VÀ TƯƠNG THÍCH
- Sender ẩn + địa chỉ receiver có cấu trúc phải được lưu xuyên suốt draft → request snapshot →
  pending tất cả trạng thái → record → backup/restore → UI detail/CSV.
- Lỗi detail/DB/mạng và reload rồi recovery không được mất snapshot hoặc dùng CTV hiện tại
  thay CTV của hóa đơn trước. Nút retry lấy intent đã lưu từ repository theo identity và tenant.
- Giữ toàn bộ logic COD/ship đã có; không tự thay tiền hóa đơn/phương thức thanh toán MISA.
- Giữ badge giảm sau hủy và nghĩa vụ thu hồi hàng tách biệt.
- Không rename DB hay xóa cấu hình cũ. Test migration/backup tương thích dữ liệu không có address fields mới.

E. KIỂM THỬ
- Mở form tự lấy sender, không còn section nguồn/shop/nhập sender; CTV A/B khác nhau không lẫn;
  thiếu khách/thiếu thông tin/hết phiên/response trễ/đóng form/chuyển giỏ chặn lưu nhầm.
- Province→district→ward: lọc tìm không dấu, reset đúng cấp, loading/retry/cache, response về sai thứ tự.
- Dữ liệu legacy có quận/huyện; test fixture đúng schema từ v1, không dùng v2 trá hình.
- Chưa chọn huyện/xã không tự lưu; đổi tỉnh không còn mã huyện/xã cũ; manual fallback có source rõ.
- API lỗi không xóa người nhận đã gõ. Đơn cũ recipient.address vẫn mở/lưu/đối soát được.
- Lưu rồi mở lại/auto capture/reload/retry giữ đủ sender, địa chỉ, COD, cờ giao một phần.
- Test gọi production modules và popup handler, không chỉ kiểm tra HTML string hoặc copy công thức.
- Chạy hồi quy Giao SG/hủy/auto capture/CTV thích hợp, phân biệt mock pass và kiểm tra trình duyệt thật.
- Không chạy request tạo/hủy hóa đơn để test, không lưu dữ liệu khách thật vào fixture/log/docs.

BÀN GIAO
Triển khai, cập nhật demo/README/notes; báo file thay đổi, test/kết quả, giới hạn đọc identity POS
và hướng dẫn reload. Không chỉ trả lời kế hoạch, không mở rộng thành tích hợp hãng vận chuyển.
```
