# Prompt bổ sung: đơn giản hóa form phí và reset popup

Yêu cầu 15/12/2026, ưu tiên hơn thiết kế phí ship/radio/reset trong các prompt cũ.

```text
Tiếp tục sửa extension tại D:\FPT\project\support_cobodenim\toolCalcCTV.
Đọc AGENTS.md nếu có, git status/diff và code hiện tại. Không ghi đè thay đổi người dùng,
không tự commit/push, không tạo giao dịch MISA thật để test.
Kết hợp yêu cầu mới này với sender ẩn tự lấy CTV và người nhận chọn địa chỉ cũ trước sáp nhập.

1. PHÍ SHIP / COD
- Trong nhóm phí chỉ còn hai input:
  “Tiền hàng cần thu hộ (VND)” và “Phí ship (VND)”.
- Bỏ hoàn toàn select “Ai chịu phí ship” và “Cách thu phí khách” cùng listener/state UI thừa.
- Quy ước của bản đơn giản: tổng COD = tiền hàng cần thu hộ + phí ship.
  Giữ dòng preview tổng COD rõ ràng; tiền hàng 0 vẫn hợp lệ khi khách đã trả trước.
- Với cấu hình mới, nếu backend model còn cần payer/collectionMode thì chuẩn hóa recipient /
  add_to_cod và separateShippingFee = 0; không để giá trị cũ ẩn điều khiển phép tính.
- Record lịch sử vẫn giữ nguyên công thức/cách thu đã lưu; không migrate COD cũ sang tổng mới.
  Nếu người dùng chủ động sửa cấu hình draft cũ thì cho thấy tổng mới rõ ràng trước lưu.
- Đây là thông tin thu hộ của extension, không tự sửa giá/phí/phương thức thanh toán MISA.

2. FORMAT TIỀN KHI GÕ
- Hai ô tiền tự định dạng hàng nghìn bằng dấu chấm: 60000 → 60.000, 1000000 → 1.000.000.
- Canonical value là VND nguyên không âm; không lưu chuỗi đã format làm số tiền trong DB.
- Dùng input type=text/inputmode=numeric hoặc cách phù hợp; type=number không chứa dấu chấm phân nhóm.
- Hỗ trợ nhập, paste chuỗi số/chuỗi định dạng VND, xóa, sửa giữa chuỗi, chọn toàn bộ rồi thay thế.
  Giữ caret hợp lý khi thêm/bớt dấu chấm; không nhảy caret cuối mỗi lần sửa ở giữa chuỗi.
- Không biến giá trị âm/chuỗi sai thành một khoản tiền hợp lệ bằng cách xóa mọi ký tự tùy ý.
  Dùng parser có quy tắc; chặn/báo sai định dạng; kiểm tra số nguyên an toàn và tổng không overflow.
- Khi ô bị xóa hết thì để trống cho nhập tiếp; không tự đổ 0 làm khó gõ. Khi lưu, chấp nhận 0
  nhưng yêu cầu nhập hai giá trị hợp lệ. Preview không giả rằng ô chưa nhập đã được xác nhận 0.
- Giá trị có sẵn khi mở chế độ sửa cũng format dấu chấm; preview COD cập nhật ngay theo giá trị chuẩn.

3. CHECKBOX GIAO MỘT PHẦN
- Bỏ hai radio Có/Không và yêu cầu chọn một radio.
- Chỉ một checkbox: [ ] Giao 1 phần.
- Mặc định bỏ tick: allowPartialDelivery=false, tick: true. Không bắt tick mới lưu được.
- Lưu Giao SG với checkbox không tick vẫn capture và theo dõi đơn giao đủ bình thường.
  shippingEnabled là cấu hình giao, độc lập allowPartialDelivery.

4. ĐÓNG POPUP THÌ CLEAR VALUE
- Dùng một close/dispose chung cho nút Đóng trên/dưới, click overlay, Escape nếu hỗ trợ,
  sau lưu thành công và sau xóa cấu hình. Gỡ listener/abort request/counter để response muộn
  không điền dữ liệu vào popup mới. Nếu code hiện không hỗ trợ Escape thì bổ sung nhất quán.
- Mỗi lần MỞ MỚI form Giao SG để nhập: người nhận, đường/ghi chú, tiền hàng và phí ship trống,
  checkbox bỏ tick; huyện/xã chưa chọn. Có thể giữ mặc định TP.HCM theo yêu cầu trước.
- Không dùng biến cfg/form state hoặc storage để khôi phục các giá trị CHƯA LƯU đã đóng.
- Sender không hiện input; tự resolve lại đúng CTV hiện tại trên POS mỗi lần mở mới.
- Đóng chưa lưu: bỏ các thay đổi chưa lưu; KHÔNG xóa cấu hình đã bấm Lưu giao SG của draft,
  hồ sơ hóa đơn, pending phục hồi hoặc lịch sử. Nếu xóa chúng thì bấm F9 sau lưu sẽ mất theo dõi.
- Sau lưu: đóng và clear buffer UI, vẫn giữ snapshot draft để thanh toán F9 lấy đúng dữ liệu.
- Tách thao tác “Nhập mới Giao SG” và “Sửa thông tin đã lưu” nếu cần:
  nút Sửa có chủ đích mới load cấu hình đã lưu; mở mới không tự giữ values lần trước.
  Đóng chế độ Sửa cũng hủy thay đổi chưa lưu, giữ snapshot cũ.
- Đơn mới tuyệt đối không dùng recipient/COD/allowPartial của đơn trước.
- Không thực hiện reset customer POS, reset hàng trong giỏ, hoặc tự thay hóa đơn MISA.

5. TEST NGHIỆM THU
- Không còn hai select phí và radio Có/Không trong popup.
- 60000 format 60.000, 1000000 format 1.000.000; paste 60.000; sửa giữa chuỗi;
  Backspace/Delete cạnh dấu chấm, chọn toàn bộ thay số, xóa trống, 0, âm/ký tự sai/overflow.
- goods=500000, ship=30000 → preview 530.000 và canonical 530000 trong record.
- Không tick vẫn lưu/capture; tick thì allowPartialDelivery=true.
- Nhập → Đóng → mở mới: field trống/checkbox false; overlay/Escape cũng vậy.
- Lưu → đóng → F9 thành công: snapshot đã lưu vẫn có đúng recipient/COD, không mất cấu hình.
- Sửa → thay dữ liệu → Đóng: snapshot cũ giữ nguyên. Đơn tiếp theo không thừa kế dữ liệu.
- Popup mới không bị request sender/address của popup cũ điền vào; listener không nhân đôi.
- Record phí cũ không thay tổng khi chỉ xem/backup/restore. Hồi quy địa chỉ legacy/sender ẩn/hủy/badge.
- Test gọi implementation thật và popup handlers; phân biệt mock pass và quan sát trên POS.

BÀN GIAO
Triển khai code, demo/tests/notes/README, nêu quy ước tổng COD = tiền hàng + ship,
và cách nhập mới/sửa cấu hình. Báo test đã chạy và giới hạn nếu có. Không chỉ trả lời kế hoạch.
```
