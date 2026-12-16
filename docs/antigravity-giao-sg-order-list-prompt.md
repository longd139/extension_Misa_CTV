# Prompt: danh sách đơn Giao SG và sửa kết quả giao thực tế

```text
Tiếp tục sửa extension tại D:\FPT\project\support_cobodenim\toolCalcCTV.
Đọc AGENTS.md nếu có, git status/diff, code hiện tại và implementation-notes.
Không ghi đè thay đổi người dùng, không tự commit/push, không tạo/sửa/hủy hóa đơn MISA để test.

YÊU CẦU MỚI
Màn hình quản lý Giao SG hiển thị danh sách tổng đơn giao Sài Gòn với đúng 6 cột:
Số HĐ | CTV (người gửi) | Khách hàng | Giá | Trạng thái | Thao tác.
Trong Thao tác phải sửa/cập nhật được kết quả giao hàng: ví dụ đơn ban đầu không tick
Giao 1 phần nhưng khách thực tế lấy 1 món, trả 1 món vẫn ghi nhận được.

1. DANH SÁCH VÀ SỐ ĐƠN
- Khi mở quản lý, mặc định hiển thị các hồ sơ Giao SG đang xử lý, thay vì chỉ tab Chưa báo kết quả.
  Thêm bộ lọc “Đang xử lý”, giữ Chờ trả/Chờ nhập kho/Đã hủy/Hoàn tất/Tất cả nếu hữu ích.
- Đang xử lý = chưa hoàn tất/đóng và chưa xác nhận hủy, phù hợp count badge menu hiện có.
- Tiêu đề có số đơn rõ ràng, ví dụ “Giao SG — 5 đơn đang xử lý”. Khi lọc/tìm kiếm,
  thêm “Hiển thị X/Y đơn” với Y là số của bộ lọc trạng thái trước search/date; không hiển thị
  số đơn toàn shop như thể extension đã đồng bộ toàn bộ dữ liệu MISA.
- Đơn đã hủy không nằm trong Đang xử lý, vẫn hiện Tất cả/Đã hủy và cảnh báo thu hồi hàng nếu còn.
- Giữ quy tắc badge chính giảm khi xác nhận hủy, 0 ẩn. Không xóa record để đạt giảm số.
- Mỗi record một dòng, không nhân đôi khi nhiều món hoặc thuộc nhiều nhóm trạng thái.

2. ĐÚNG NGỮ NGHĨA 6 CỘT
- Số HĐ: refNo; ngày/tuổi đơn có thể là dòng phụ trong ô này, không thêm cột thứ 7.
- CTV (người gửi): shippingConfig.sender.name, có SĐT ở dòng phụ nếu cần.
  Record cũ thiếu sender có thể dùng tên khách MISA làm fallback, ghi rõ “CTV theo hóa đơn”;
  không lấy CTV đang chọn trên POS cho record cũ.
- Khách hàng: NGƯỜI NHẬN shippingConfig.recipient.name; SĐT/địa chỉ có thể ở dòng phụ/chi tiết.
  Không dùng r.customerName ở cột này khi đó là tên CTV trên hóa đơn MISA.
  Record cũ không có recipient hiện “Chưa có thông tin người nhận”, không giả CTV thành khách nhận.
- Giá: quy ước hiển thị tổng COD đã lưu shippingConfig.totalCod, kèm dòng phụ
  “Tiền hàng ... + Ship ...” cho cấu hình mới. Gắn nhãn phụ “COD” để tránh nhầm doanh thu.
  Với record có fee mode lịch sử khác, hiển thị đúng tổng COD đã lưu và phí thu riêng nếu có;
  không tự đổi lịch sử thành cộng ship. Nếu thiếu config, hiển thị tổng hóa đơn gốc với nhãn
  “Giá HĐ”, không giả đó là COD. 0 là hợp lệ, không dùng || để biến 0 thành tổng hóa đơn.
  Format VND 60.000 đ. Không tự tính lại COD sau khách nhận một phần bằng tỷ lệ tổng tiền.
- Trạng thái: kết quả thật và phần còn phải làm, có thể đồng thời Giao một phần/Chờ trả/Chờ nhập kho.
  Phân biệt “Cho phép giao 1 phần” (cấu hình ban đầu) với “Đã giao một phần” (kết quả thực tế).
- Thao tác: “Chi tiết” và “Cập nhật giao hàng” hoặc menu tương đương, dễ thấy và thao tác được.
- Search bổ sung tên/SĐT CTV và người nhận bên cạnh refNo/SKU. Escape mọi text, layout responsive.
- Empty-state colspan=6 và export nếu dùng cùng bảng phải đúng ngữ nghĩa mới.

3. CẬP NHẬT GIAO HÀNG DÙ BAN ĐẦU KHÔNG TICK
- allowPartialDelivery=false là yêu cầu giao ban đầu, không được khóa ghi nhận thực tế.
- “Cập nhật giao hàng” mở modal/chi tiết theo đúng recordKey, hiện SKU đầy đủ màu/size,
  số gửi gốc, số khách nhận, số cần trả, số chưa rõ, hàng đã nhận về và đã nhập kho.
- Cho nhập số khách nhận/cần trả từng dòng, kể cả hai món cùng SKU trên hai RefDetailID khác nhau.
- Ví dụ 2 món: khách nhận 1, cần trả 1 → lưu và hiển thị kết quả Giao một phần + Chờ trả 1.
  Chưa được tính shop đã nhận lại. Shipper trả về thì dùng luồng nhận hàng thực tế hiện có.
- Với allowPartialDelivery=false mà phát sinh giao một phần: hiện ghi chú ngắn về ngoại lệ và
  yêu cầu lý do từ 1 ký tự, lưu event actor/time/before-after/reason. Không bắt sửa cấu hình
  allowPartialDelivery sang true mới lưu, không ghi đè mất yêu cầu giao ban đầu.
- Kết quả “giao một phần” tính trên toàn đơn: có số khách nhận >0 và số báo cần trả >0;
  không đánh dấu chỉ vì cờ cấu hình true hoặc vì còn một số món chưa báo kết quả.
- Có thể khách nhận hết/hoàn hết/chưa đủ kết quả. Giữ invariant nguyên không âm,
  accepted+returnExpected<=sent, restocked<=received<=returnExpected.
- Sửa kết quả sau khi đã nhận hàng/nhập kho phải giữ invariant; nếu mâu thuẫn thì báo cụ thể,
  dùng luồng sửa sai có lý do thay vì reset số lượng hay xóa lịch sử.
- Record hoàn tất nếu sửa lại phát sinh chờ trả thì mở lại đúng trạng thái và tăng count active
  sau commit; record đã hủy không tự được mở lại như hóa đơn còn hiệu lực.
- Hủy MISA và nghĩa vụ thu hồi vẫn tách biệt. Không thao tác ghi MISA trong chức năng này.

4. LƯU TRỮ VÀ CẬP NHẬT UI
- Tận dụng reportLineOutcomes/repository/events hiện có, thêm validation ngoại lệ tại domain/service
  chứ không chỉ UI. Không thêm record mới cho thao tác sửa.
- expectedRevision/operationId/transaction chống ghi đè và click lặp; lỗi lưu giữ dữ liệu để thử lại.
- Thành công refresh row/status/filters/count/badge/chi tiết; thay đổi từ tab khác cập nhật phù hợp.
- Giữ snapshot sender/recipient/COD và danh tính dòng hàng, lịch sử. Không load cấu hình của draft POS
  hiện tại vào record đang sửa. Không tự thay tiền hàng MISA/COD đã khai báo khi chỉ sửa kết quả món.
- Record/backup cũ vẫn xem và cập nhật được, không ép nhập lại địa chỉ mới xử lý hàng được.

5. TEST NGHIỆM THU
- 6 cột đúng thứ tự, CTV A và người nhận B hiển thị đúng hai người khác nhau.
- COD 0, thiếu shippingConfig, phí lịch sử thu riêng và tên người nhận thiếu: fallback rõ ràng.
- Mở mặc định thấy toàn bộ đang xử lý; số tổng/lọc/tìm/date không đếm trùng; hủy giảm badge.
- Cấu hình không giao một phần: 2 món → nhận 1/trả 1, lý do “.” → lưu đúng, giữ flag gốc false,
  tạo audit event, không tự nhận hàng/nhập kho, không thay COD. Không có lý do thì báo thiếu.
- Hai dòng cùng SKU, size khác, qty>1, hoàn toàn bộ/giao đủ/báo thiếu kết quả và sửa sau nhận hoàn.
- Sửa đơn hoàn tất thành cần thu hồi → trạng thái/count mở lại đúng; đơn đã hủy không bị kích hoạt lại.
- Click lặp/revision conflict/reload giữ dữ liệu. Test gọi implementation thật + UI handler,
  không copy công thức. Hồi quy hủy/sender ẩn/địa chỉ legacy/format/reset popup/auto capture.
- Không tạo đơn MISA thật để test. Phân biệt mock pass và đã quan sát POS thật.

BÀN GIAO
Triển khai code/demo/tests, cập nhật notes/README, báo file thay đổi và test thực tế đã chạy.
Giữ ghi chú “Dữ liệu trên máy này”, không quảng bá toàn bộ đơn nhiều máy đã đồng bộ.
Không chỉ trả lời kế hoạch.
```
