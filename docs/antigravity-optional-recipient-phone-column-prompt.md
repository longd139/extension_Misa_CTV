# Prompt bổ sung: người nhận tùy chọn, nhận là CTV, cột SĐT

Yêu cầu mới 15/12/2026. Ưu tiên hơn validation bắt buộc người nhận và bảng 6 cột trong các prompt trước.

```text
Tiếp tục sửa extension tại D:\FPT\project\support_cobodenim\toolCalcCTV.
Đọc AGENTS.md nếu có, git status/diff và implementation hiện tại trước khi sửa.
Không ghi đè thay đổi người dùng, không tự commit/push, không chạy giao dịch ghi MISA để test.
Kết hợp docs/antigravity-giao-sg-order-list-prompt.md với các yêu cầu ưu tiên mới dưới đây.

1. NGƯỜI NHẬN KHÔNG BẮT BUỘC
- Shop cần xử lý gấp: cho phép lưu khi người nhận null/trống hoàn toàn hoặc chỉ có một phần
  tên/SĐT/địa chỉ. Không chặn Lưu giao SG, thanh toán F9, capture hoặc recovery vì thiếu người nhận.
- Bỏ dấu * và yêu cầu required đối với tên/SĐT/tỉnh/huyện/xã/số nhà người nhận.
  Chú thích “Có thể bổ sung người nhận sau”. Không thay đổi yêu cầu tiền hàng/phí ship/người gửi
  chỉ vì thay đổi này; không tự bỏ kiểm tra identity CTV đang chọn trên POS.
- Xử lý null/undefined/{} ở domain, UI, repository, bridge, pending, migration, backup/restore,
  search/detail/list/CSV. Không chỉ bỏ validation ở HTML.
- Canonical có thể dùng recipient:null khi hoàn toàn trống; nếu dùng object các trường rỗng thì
  ghi rõ quy ước, vẫn đọc được null từ dữ liệu cũ. Không gọi recipient.name khi recipient=null.
- TP.HCM gợi ý sẵn trên form không đủ để coi đã có người nhận/địa chỉ thật. Khi không nhập
  gì, không lưu “Thành phố Hồ Chí Minh” thành fullAddress rồi coi địa chỉ hoàn chỉnh.
- Cho lưu tỉnh/huyện đã chọn dù chưa có xã/đường. Kiểm tra tính nhất quán cha-con đối với mã
  đã có; không tự gán mã xã/huyện mặc định để vượt validation.
- Hiện nhãn “Thiếu thông tin người nhận” riêng trên danh sách/chi tiết khi thiếu tên/SĐT/địa chỉ
  hoàn chỉnh. Nhãn này là completeness, không tự thay kết quả giao hàng hoặc isCompleted hàng hóa.
- Cho “Bổ sung/Sửa người nhận” từ hồ sơ đã tạo, lưu audit actor/time/before-after/reason thích hợp,
  operationId/revision chống click lặp/xung đột. Không tạo record mới hay sửa khách MISA.
- Bổ sung người nhận không reset số lượng giao/hoàn/nhập kho, COD hoặc trạng thái hủy.

2. NGƯỜI NHẬN LÀ CTV/NGƯỜI GỬI
- Thêm checkbox “Người nhận là CTV/người gửi”, mặc định bỏ tick khi mở mới.
- Tick: lấy snapshot sender đã xác minh của đúng draft từ POS, sao chép tên/SĐT/địa chỉ sang
  receiver; người gửi vẫn giữ nguyên. Có loading nếu chưa resolve, không lấy CTV trước đó.
- Nếu chưa có sender đã xác minh: không đánh dấu đã copy thành công; hiện cần chọn CTV/Thử lại.
  Người dùng vẫn có thể bỏ tick và lưu receiver trống, theo quy tắc ở mục 1.
- Địa chỉ CTV từ MISA có thể chỉ là text. Lưu nguyên văn address/fullAddress với
  addressSource='sender_snapshot' và sourceCustomerId, không ép đủ dropdown 3 cấp,
  không tự đoán các mã tỉnh/huyện/xã hoặc gán tên đường vào mã địa giới.
- Cho hiển thị địa chỉ text lấy từ CTV và lựa chọn “Chỉnh địa chỉ” nếu cần; không sửa dữ liệu
  CTV trên MISA. Nếu người dùng sửa receiver sau copy, đổi source phù hợp và bỏ tick/đánh dấu
  đã chỉnh để checkbox không còn tuyên bố dữ liệu bằng sender khi đã khác.
- Bỏ tick: giữ bản copy làm thông tin có thể chỉnh sửa (không xóa đột ngột dữ liệu người dùng),
  chuyển sang chế độ receiver nhập riêng. Nhập liệu mới/clear popup vẫn theo cơ chế reset cũ.
- Không dùng reference chung sender/recipient. Sender đổi không âm thầm sửa hồ sơ receiver đã lưu;
  nếu đang tick trong popup và context CTV thay đổi, invalidate và yêu cầu resolve lại trước copy.
- Checkbox này độc lập checkbox “Giao 1 phần”; cả hai trạng thái không điều khiển lẫn nhau.
- Lưu source/mode cần thiết để Sửa hiển thị đúng; mở mới bỏ tick và clear recipient như yêu cầu trước.

3. BẢNG 7 CỘT
Thứ tự chính xác:
Số HĐ | CTV (người gửi) | Khách hàng | SĐT | Giá | Trạng thái | Thao tác.
- Khách hàng và SĐT đều lấy từ NGƯỜI NHẬN, không lấy số CTV nếu receiver chưa có thông tin.
- Receiver=null: Khách hàng “Chưa bổ sung”, SĐT “—”, nhãn thiếu thông tin; không hiển thị
  “null”/“undefined” hoặc tự dùng CTV như đã chọn người nhận là CTV.
- Khi người dùng chọn nhận là CTV thì bảng hiển thị tên/SĐT đã copy từ snapshot đó.
- Giữ leading zero trong số điện thoại, dùng string; escape text và không tạo URL tùy ý từ input.
- Giá vẫn là COD có nhãn đúng theo prompt danh sách; không đổi nghĩa vì thêm SĐT.
- Cập nhật colspan=7, widths/responsive, empty state và CSV tương ứng; search số người nhận
  vẫn hoạt động khi receiver null. Giữ thông tin CTV và người nhận tách biệt.
- Các thao tác cập nhật giao hàng một phần dù ban đầu không tick vẫn giữ nguyên.

4. TƯƠNG THÍCH VÀ TEST
- Lưu mới receiver trống hoàn toàn → F9 capture → reload → list/detail/CSV/backup/restore không lỗi.
- Receiver chỉ có tên, chỉ SĐT, chỉ đường, chọn tỉnh+huyện chưa xã đều lưu được; không tự coi
  default TP.HCM là địa chỉ đầy đủ. Mã cha-con mâu thuẫn phải báo cụ thể hoặc reset đúng.
- Null receiver xuyên suốt pending/recovery không bị biến thành tên CTV hoặc mất config COD.
- Copy sender đủ/thiếu thông tin; response cũ, đổi CTV, đóng popup, tick rồi bỏ tick; không trộn
  dữ liệu người gửi/người nhận, không mutate sender, không tự đoán địa giới từ address string.
- Receiver được copy có địa chỉ text vẫn lưu/mở Sửa được; hai checkbox độc lập.
- Bổ sung receiver sau tạo giữ nguyên recordKey, COD, kết quả giao/trả, history; revision conflict
  không ghi đè. List refresh ngay sau save.
- Bảng 7 cột, số điện thoại bắt đầu 0, receiver null và source sender_snapshot đúng mapping;
  CSV không lỗi null và chống formula injection với các ô text người dùng.
- Chạy các test liên quan và hồi quy, test gọi implementation thật, không copy công thức.
- Không tạo/hủy hóa đơn thật chỉ để test, không log dữ liệu khách thật hoặc token.

BÀN GIAO
Triển khai code/demo/tests/README/notes, báo file thay đổi, test đã chạy và giới hạn nếu có.
Giữ scope dữ liệu cục bộ như hiện tại. Không chỉ trả lời kế hoạch.
```
