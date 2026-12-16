# Prompt bổ sung: sửa đầy đủ thông tin giao SG cho hóa đơn đã thêm

```text
Tiếp tục sau khi hoàn tất prompt danh sách hóa đơn/cột khách hàng/xem chi tiết đang chạy.
Repo: D:\FPT\project\support_cobodenim\toolCalcCTV.
Đọc AGENTS.md nếu có, git status/diff và code mới nhất; giữ nguyên công việc đang làm,
không rollback hoặc ghi đè thay đổi khác, không tự commit/push.

VẤN ĐỀ
Hóa đơn thêm từ danh sách có thể chưa có shippingConfig. Nút Bổ sung người nhận hiện chỉ
có tên/SĐT/địa chỉ/ghi chú, thiếu tiền hàng COD, phí ship và cấu hình giao một phần.
Shop cần bổ sung/sửa TOÀN BỘ thông tin giao SG tại đây, không phải chỉ sửa người nhận.

1. MỞ RỘNG FORM
- Đổi nhãn nút thành “Bổ sung giao SG” nếu chưa có cấu hình, “Sửa giao SG” nếu đã có.
  Tiêu đề form “Bổ sung / Sửa thông tin giao SG”, nút lưu “Lưu thông tin giao SG”.
- Reuse component/schema/validation/parser từ form Giao SG đã có, không copy thành một form
  khác bị lệch tính năng. Giữ phù hợp context sửa record đã tạo, không lấy config draft POS hiện tại.
- Có đầy đủ:
  a. Người nhận nullable: tên, SĐT, địa chỉ chọn Tỉnh/TP→Quận/Huyện→Phường/Xã trước sáp nhập
     07/2025 + số nhà/đường, fallback địa chỉ text lịch sử/nhập tay như form hiện có.
  b. Checkbox “Người nhận là CTV/người gửi”, lấy từ snapshot CTV CỦA HÓA ĐƠN ĐANG SỬA.
  c. Tiền hàng cần thu hộ (VND), Phí ship (VND), preview tổng COD = tiền hàng + ship.
     Không thêm lại Ai chịu phí/Cách thu ship đã yêu cầu bỏ.
  d. Checkbox “Giao 1 phần”; phía dưới hai trường nullable độc lập:
     “Số lượng hàng dự kiến hoàn về” và “Tên món hàng dự kiến hoàn về”.
  e. Ghi chú giao hàng và lý do sửa ngắn nếu event cần; 1 ký tự hợp lệ theo quy tắc đã chốt.
- Không thêm thao tác sửa API hóa đơn MISA. Đây là cập nhật dữ liệu giao hàng local.

2. LOAD DỮ LIỆU ĐÚNG RECORD
- Có shippingConfig thì prefill đúng receiver/COD/ship/allowPartial/ghi chú dự kiến,
  kể cả 0 và false; không dùng || fallback làm mất các giá trị hợp lệ.
- Không có shippingConfig: người nhận trống, tiền hàng/ship chưa khai báo để trống,
  checkbox false. Không tự coi totalAmount hóa đơn là COD chưa thu và không giả giá trị trống là 0.
- Sender không hiển thị form nhập. Dùng sender snapshot của record hoặc đọc đúng customer
  của hóa đơn này qua RefID/customerId đã xác minh để bổ sung; TUYỆT ĐỐI không lấy CTV đang
  chọn trên POS vì người dùng có thể đang lên đơn khác.
- Nếu thiếu identity CTV, cho sửa thông tin giao nhận/COD local theo policy record cũ phù hợp;
  không bịa tên người gửi hoặc gán khách POS hiện tại để vượt validation. Checkbox nhận là CTV
  không copy được thì báo rõ và vẫn cho người nhận nhập riêng/null.
- Data model phải hỗ trợ shippingConfig tối thiểu cho record legacy khi sender còn chưa xác minh,
  không ép form edit invoice cũ đáp ứng validation identity dành cho việc capture giỏ mới.
- Record có address text cũ vẫn mở/lưu được, không ép chọn lại đủ 3 cấp; null recipient không lỗi.

3. LƯU VÀ BẢO TOÀN LỊCH SỬ
- Hai ô tiền format khi gõ 60000→60.000, canonical số nguyên không âm an toàn; tiền 0 hợp lệ.
- Để không khóa thao tác chỉ bổ sung tên/SĐT trên đơn gấp: nếu hai khoản tiền đều chưa khai báo,
  cho lưu thông tin nhận với trạng thái “Chưa khai báo COD”; không tạo totalCod=0 giả.
  Nếu muốn tính COD, yêu cầu nhập đủ hai khoản (có thể nhập 0); chỉ nhập một khoản thì báo cần
  bổ sung khoản còn lại trước khi lưu thay đổi tiền, không tự giả 0.
- Với config cũ đã có tiền: sửa receiver không xóa hoặc tính lại tiền ngoài ý muốn.
  Mode thu phí lịch sử khác phải được giữ khi chỉ sửa receiver; nếu người dùng chủ động sửa phí,
  áp quy ước mới tiền hàng+ship với preview rõ, không đổi dữ liệu cũ âm thầm.
- Lưu partial update qua domain/repository transaction + expectedRevision + operationId;
  kiểm tra code updateRecipient cũ không thay toàn shippingConfig làm mất sender/COD/flags.
- Lưu audit before/after actor/time; ghi chú dự kiến không tự tăng số cần trả/đã về.
- Không đổi số hàng gửi/khách nhận/hàng hoàn, handover batch, trạng thái hóa đơn MISA,
  giờ bàn giao hoặc workflow hoàn tất chỉ vì sửa cấu hình giao nhận.
- Đơn đã hủy vẫn read-only, service chặn update như policy đã chốt.
- Đơn đã bàn giao: sửa COD local phải lưu event giá trị mới, giữ snapshot COD lúc bàn giao
  trong batch để báo cáo lịch sử không bị thay đổi ngầm. Có nhắc ngắn thay đổi áp dụng thông tin
  giao hiện tại, không sửa dữ liệu MISA hoặc chứng minh shipper đã thu số tiền mới.
- Sau lưu: refresh chi tiết, cột Khách hàng/SĐT/Giá của list, tổng trong phạm vi phù hợp,
  các nhãn thiếu thông tin và trạng thái cấu hình ngay, không F5.
- Đóng chưa lưu hủy buffer edit, giữ record cũ; lần mở Sửa tiếp theo load record đã lưu.

4. TEST
- Hóa đơn thêm từ list chưa có config → bổ sung nhận/COD/ship/giao một phần thành công.
- Receiver nullable, nhận là CTV hóa đơn A khi POS đang chọn khách B không bị điền B.
- 500.000+30.000→530.000, 0 hợp lệ; chưa khai báo không hiển thị thành COD0 giả;
  số âm/overflow/sai format bị chặn; config historical mode không mất khi sửa receiver.
- allowPartial false/true, hai ô dự kiến null/null, số/null, null/tên và 0 không bị mất.
- Lưu receiver không làm mất sender/tiền/flags/address mode; lưu tiền không xóa receiver.
- Đã bàn giao thay COD local giữ nguyên batch snapshot báo cáo, không cập nhật MISA.
- Cancelled chặn, conflict/retry/click đôi/reload/backup giữ cấu hình và lịch sử đầy đủ.
- Test handler UI/domain/repository thật và hồi quy form Giao SG tạo mới, format/reset,
  sender, legacy address, danh sách hóa đơn theo ngày và xem chi tiết đang được triển khai.
- Spy transport không có mutation MISA; không tạo hóa đơn thật để test.

VERSION VÀ BÀN GIAO
- Đọc version thực tế SAU prompt đang chạy, tăng patch một lần cho đợt bổ sung code này,
  không hardcode 1.0.4 từ ảnh hoặc hạ version. Hiển thị version động, cập nhật CHANGELOG/notes/README.
  Nếu gộp cùng đợt chưa bàn giao của prompt đang chạy, một lần tăng cho toàn đợt là đủ.
- Báo files/tests và version cũ→mới; hướng dẫn Reload extension rồi F5 POS.
- Triển khai phần này sau phần đang chạy, không bỏ dở yêu cầu trước và không chỉ trả lời kế hoạch.
```
