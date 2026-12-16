# Prompt: bỏ tab Đang xử lý, mặc định Chờ bàn giao

```text
Sửa extension tại D:\FPT\project\support_cobodenim\toolCalcCTV.
Đọc AGENTS.md nếu có, git status/diff và code thực tế; không ghi đè thay đổi người dùng,
không tự commit/push, không tạo giao dịch MISA thật để test.

YÊU CẦU MỚI ƯU TIÊN
- Bỏ tab “Đang xử lý”.
- Mở quản lý Giao SG mặc định tab “Chờ bàn giao”.
- Mọi đơn giao mới tạo thành công đều ở Chờ bàn giao.
- Người dùng chọn đơn và xác nhận “Bàn giao shipper” thì các đơn đó chuyển sang Đang giao.
- Đơn phát sinh sau đợt bàn giao vẫn Chờ bàn giao, không tự nhập vào đợt đã giao.

1. TABS / DEFAULT / TIÊU ĐỀ
- Bỏ UI tab active_processing/Đang xử lý và mọi navigation trỏ vào tab đó.
- Các tab còn: Chờ bàn giao, Đang giao, Chờ trả hàng, Chờ nhập kho, Đã hủy, Hoàn tất, Tất cả.
- currentFilter mặc định Chờ bàn giao khi mở mới. Nếu có state lưu key Đang xử lý cũ,
  normalize về Chờ bàn giao, không render một filter ẩn gây danh sách khó hiểu.
- Tiêu đề bỏ “N đơn đang xử lý”; dùng “Giao SG” và summary
  “X chờ bàn giao · Y đang giao”, hoặc số của tab đang chọn với nhãn tương ứng.
- Giữ badge menu tổng đơn còn việc chưa hủy/hoàn tất/đóng, không đổi nghĩa thành chỉ số tab
  Chờ bàn giao khiến badge mất khi shipper lấy hàng. Bàn giao không làm giảm tổng còn việc.

2. ĐƠN CŨ CHƯA XÁC ĐỊNH
- Ảnh thực tế có đơn active hiện “Chưa xác định bàn giao” nhưng Chờ bàn giao=0;
  phải đưa đơn chưa từng bàn giao này vào Chờ bàn giao, chọn và bàn giao được ngay.
- Record thiếu handoverStatus/unknown và KHÔNG có bằng chứng bàn giao/kết quả giao thực tế:
  normalize/derive thành waiting, không yêu cầu bước xác nhận khác.
- Đơn đã có handedOverAt/batch xác thực vẫn Đang giao, không chuyển ngược về chờ vì migration.
- Record cũ có dữ liệu nhận/trả/nhập kho thực tế vẫn giữ hàng đợi tương ứng; không reset số lượng,
  không ép mọi đơn lịch sử quay lại chờ bàn giao.
- “Mọi đơn” ở đây là đơn mới/chưa bàn giao còn hiệu lực; đơn đã hủy/hoàn tất/đóng không bị sống lại.
- Nhãn “Chưa xác định bàn giao” không còn cho nhóm mới được normalize waiting; hiện “Chờ bàn giao”.
- Áp dụng cả domain filter/count và UI/service eligibility. Không chỉ đổi chữ trên màn hình.

3. CHỌN VÀ BÀN GIAO
- Ở Chờ bàn giao có cách chọn đơn rõ ràng (checkbox ô Thao tác hoặc popup chọn đơn)
  và CTA “Bàn giao shipper (N)” đếm đúng số được chọn.
- Chọn tất cả chỉ trong danh sách hiển thị/đã lọc, không âm thầm chọn đơn ẩn.
- Xác nhận trước bàn giao hiện số HĐ/số đơn/tổng hàng/COD đã biết.
- Commit batch + record + history + operationId nhất quán; cập nhật handoverStatus=handed_over,
  handedOverAt/actor/batchId. Không dùng thao tác DISPATCHED dành cho hàng hoàn để biến
  hàng đang gửi thành số cần trả. Không chỉnh accepted/returnExpected/received/restocked/COD.
- Commit xong đơn biến mất khỏi Chờ bàn giao, xuất hiện Đang giao; refresh count/summary/menu.
  Có toast “Đã bàn giao N đơn” và nút Xem Đang giao nếu phù hợp.
- Chỉ chuyển những recordKey đã chọn trong snapshot. Đơn mới tạo khi popup xác nhận đang mở
  hoặc sau commit vẫn waiting. Click đôi/retry không tạo batch/event trùng.
- Revalidate tenant/revision/status lúc ghi. Đơn vừa bị hủy ở tab khác không được bàn giao.
- Đang giao có thể phát sinh giao đủ/giao một phần/hoàn; các bước kết quả và nhận hàng vẫn giữ.
- Các filter Chờ trả/Chờ kho có thể giao nhau theo nghiệp vụ hiện có, nhưng chưa bàn giao
  không bị coi là shipper đang giao chỉ vì đã thanh toán hóa đơn.

4. HỦY LÀ KẾT THÚC — KHÔNG HỒI QUY
- Giữ yêu cầu docs/antigravity-cancel-final-no-confirmation-prompt.md:
  cancelled chỉ ở Đã hủy/Tất cả, không yêu cầu hàng ở đâu, không banner đối soát đơn hủy,
  không tính vào hàng đợi/badge cần xử lý, chi tiết read-only.
- Ảnh mới vẫn còn banner “Có 4 đơn đã hủy ... còn hàng cần đối soát”. Kiểm tra code thật:
  nếu chưa bỏ thì hoàn thành việc bỏ theo yêu cầu đã chốt, không coi banner này là cần giữ.
- Không xóa record hoặc giả hàng đã nhận để đạt bỏ banner/chuyển trạng thái.

5. TEST / BÀN GIAO
- Không còn tab Đang xử lý; mở mới và state filter cũ đều vào Chờ bàn giao.
- Đơn active thiếu handoverStatus chưa có kết quả → hiện Chờ bàn giao, count đúng, chọn bàn giao được.
- 3 đơn waiting, chọn 2 → 1 waiting + 2 đang giao; thêm đơn thứ 4 → 2 waiting + 2 đang giao.
- Đơn tạo trong lúc xác nhận batch không tự được thêm. Reload vẫn đúng batch/trạng thái.
- Đơn có batch cũ/kết quả hoàn/chờ nhập kho/hoàn tất/hủy không bị reset về waiting.
- Unknown legacy có kết quả thật giữ đúng lịch sử, không bịa timestamp.
- Hủy khi đang chọn, revision conflict, click đôi, worker restart/retry, nhiều tab, backup/restore.
- Không có banner/custody confirmation trên các cancelled cũ, count hủy/menu đúng.
- Test gọi production domain/service và handler chọn/bàn giao UI, không chỉ so HTML.
- Chạy hồi quy liên quan, cập nhật demo/README/notes; báo file thay đổi, test đã chạy và giới hạn.
- Không tạo/hủy đơn MISA thật để test, không chỉ trả lời kế hoạch.
```
