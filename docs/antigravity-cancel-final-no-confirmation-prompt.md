# Prompt: hủy MISA là kết thúc, không xác nhận bổ sung

Yêu cầu mới 15/12/2026 thay thế quy tắc đơn hủy còn cần xác nhận custody/đối soát trong các prompt trước.

```text
Sửa extension tại D:\FPT\project\support_cobodenim\toolCalcCTV.
Đọc AGENTS.md nếu có, git status/diff và implementation hiện tại trước khi sửa.
Không ghi đè thay đổi người dùng, không tự commit/push; không tạo/hủy hóa đơn MISA thật để test.

YÊU CẦU RÕ RÀNG CỦA SHOP
Một hóa đơn ĐÃ HỦY TRÊN MISA thì trong Giao SG coi là kết thúc, chỉ hiện “Đã hủy”.
Không bắt xác nhận lại, không bắt xác nhận hàng đang ở đâu, không nhắc đối soát hàng đơn hủy.
Yêu cầu này thay thế cách xử lý trước đây kể cả đơn đã bàn giao và các đơn hủy cũ.
Không tranh luận/giữ lại bước bắt buộc này dưới tên khác.

1. TRẠNG THÁI VÀ BỘ LỌC
- Khi đã xác nhận hủy từ response MISA hoặc record cũ đã có misaStatus=cancelled,
  coi là cancelled terminal, loại khỏi mọi hàng đợi cần xử lý.
- Không tính vào Đang xử lý, Chờ bàn giao, Đang giao, Chờ trả, Chờ nhập kho và badge menu chính.
- Chỉ hiện trong Đã hủy và Tất cả; không nhập chung vào Hoàn tất giao hàng.
- Tách cancelledTerminal khỏi completedDelivery nếu cần. Không đặt isCompleted chung rồi làm
  đơn hủy chảy vào tab Hoàn tất hoặc làm báo cáo hiểu là giao thành công.
- Hủy thành công refresh row/count/filter/header/menu badge ngay; badge 0 thì ẩn.

2. BỎ UI THỪA ĐỐI VỚI ĐƠN ĐÃ HỦY
- Bỏ banner “Có N đơn đã hủy trên MISA nhưng còn hàng cần đối soát”.
- Bỏ badge “Cần xác nhận hàng ở đâu”, tiến độ Chưa báo KQ/Chờ trả/Chờ kho như việc phải làm
  trên dòng đã hủy. Dòng đó chỉ cần trạng thái “Đã hủy”.
- Bỏ section “Xác nhận tình trạng hàng thực tế” và các nút “Hàng chưa giao, đang ở shop (Đóng)” /
  “Hàng đã giao / cần thu hồi” trong chi tiết đơn đã hủy.
- Không hiện nút Nhân viên xác nhận đã hủy trên MISA trên hồ sơ đã hủy.
- Danh sách Đã hủy: Thao tác chỉ cần Chi tiết để xem lịch sử; bỏ Sửa/Bổ sung nhận, Cập nhật giao,
  chọn bàn giao, nhận hàng, nhập kho hoặc thao tác làm sống lại workflow.
- Chi tiết đơn hủy read-only: giữ thông tin gốc, lịch sử, batch nếu có; không bắt bổ sung gì.
- Nếu đang ở tab Đã hủy, ẩn/disable CTA Bàn giao shipper và không cho chọn các đơn hủy.

3. KHÔNG XÓA HAY GIẢ DỮ LIỆU
- Không xóa record/history/line quantities/batch và không giả accepted/received/restocked để đạt
  kết thúc. Cancel là quy tắc kết thúc workflow, không phải bằng chứng đã giao/đã nhận hoàn.
- Không tự nhập kho/hoàn tiền/sửa MISA. Lịch sử hàng cũ vẫn đọc được trong chi tiết nhưng
  không tạo cảnh báo hay việc bắt buộc cho đơn cancelled.
- Service/domain chặn ghi bàn giao/cập nhật giao/nhận hoàn/nhập kho/bổ sung người nhận vào
  đơn cancelled, trả thông báo ngắn “Hóa đơn đã hủy, chỉ xem lịch sử”. Không chỉ ẩn button UI.
- Batch có một đơn vừa hủy ở tab khác: loại/chặn đúng record tại transaction theo tenant/revision,
  hiện kết quả rõ và không ghi đè cancellation.

4. ÁP DỤNG NGAY CHO ĐƠN HỦY CŨ
- Các record đã có misaStatus=cancelled nhưng goodsCustody=unknown, needsReconciliation=true,
  còn returnExpectedQty/received/restocked hoặc chưa archive vẫn tự áp dụng policy terminal mới.
- Không yêu cầu người dùng mở từng đơn xác nhận hay xóa thủ công 4 đơn trong ảnh.
- Có thể thực hiện bằng derived policy thống nhất, không cần thay/xóa snapshot gốc hàng loạt.
- Backup/restore dữ liệu cũ vẫn áp dụng chính sách mới và không hồi sinh banner/đếm active.

5. CHỈ KẾT THÚC KHI CÓ BẰNG CHỨNG ĐÃ HỦY
- Giữ interceptor hủy đã xác minh: request save-sync có RefID và tổ hợp trường hủy, response
  HTTP thành công/Success:true/Code:200/Data:{} → map đúng requestId/tenant/RefID rồi cancelled.
- Request gửi đi một mình, timeout, HTTP error, hết phiên hoặc JSON lỗi không chứng minh MISA hủy.
  Trạng thái chưa rõ không được tự bulk-convert thành cancelled chỉ để làm mất số.
- Giữ recovery khi MISA hủy thành công nhưng DB lỗi, retry không gửi lại request hủy.
  Nếu request cũ chưa có response/nguồn chứng minh thì giữ cách kiểm tra/khôi phục phù hợp;
  yêu cầu không xác nhận thêm áp dụng cho hóa đơn đã được xác định hủy thành công.

6. TEST
- Fixture như 4 đơn ảnh: cancelled + custody unknown → không banner/không yêu cầu xác nhận,
  không vào active/chờ trả/chờ kho/badge; chỉ ở Đã hủy/Tất cả, Chi tiết read-only.
- Đơn cancelled có hàng chưa về, đã nhập kho một phần, needsReconciliation: policy terminal
  giống nhau, số lượng/lịch sử gốc vẫn nguyên vẹn, không biến thành giao thành công.
- Đơn active đang giao/hoàn một phần vẫn đối soát như cũ; không bỏ toàn bộ nghiệp vụ nhận hoàn.
- Hủy tự động, hủy record cũ, duplicate event, lỗi DB rồi retry, reload, nhiều tab, backup/restore.
- Service từ chối cập nhật nghiệp vụ vào đơn đã hủy; batch có đơn hủy không tạo handover mới.
- Test filter/count/header/badge/render list/detail gọi implementation thật và handler UI.
- Cập nhật các test cũ đang đòi cancelledNeedsCustodyDecision/cancelledWithPendingGoodsCount
  như hành vi đúng: đó là yêu cầu cũ, nay phải thay. Không chỉ bỏ assertions để test xanh.
- Chạy các suite liên quan/hồi quy, báo thực tế pass/fail và giới hạn POS thật.

BÀN GIAO
Triển khai code, demo/tests/notes/README theo policy mới. Báo file thay đổi và test đã chạy.
Người dùng chỉ cần reload extension + F5 POS, đơn đã hủy cũ tự hết yêu cầu xác nhận bổ sung.
Không chỉ trả lời kế hoạch.
```
