# Prompt: đóng ca giao trước khi bàn giao ca mới

## Ghi nhận review ngày 15/12/2026

- Working tree hiện có nhiều thay đổi chưa commit; manifest/CHANGELOG hiện 1.0.6. Không rollback chúng.
- Đã chạy: test_complete_shipping_info_editor.js (6 nhóm), test_handover_and_return_notes.js (4),
  test_waiting_handover_default.js (3), test_delivery_summary_and_no_restock.js (3). Các nhóm hiển thị đều pass.
- Đây là kiểm tra source và test mô phỏng, không phải nghiệm thu POS thật toàn bộ.
- store.handoverBatch hiện kiểm tra từng đơn/revision/tenant nhưng không kiểm tra ca còn mở.
- computeRecordSummary.isInDelivery hiện phụ thuộc hasUnresolved, vì vậy chỉ kiểm tra tab đang hiển thị
  không đủ để bảo đảm có xác nhận đóng ca rõ ràng và nhất quán qua nhiều tab.

```text
Triển khai tại D:\FPT\project\support_cobodenim\toolCalcCTV.
Đọc AGENTS.md, git status/diff, code hiện tại và implementation-notes trước khi sửa.
Giữ nguyên thay đổi đang có, không tự commit/push hoặc reset repo. Không gọi mutation MISA để test.

YÊU CẦU MỚI
Shop có một shipper. Khi ca giao trước còn mở/chưa được xác nhận kết thúc, không cho bàn giao ca mới.
Phải có hành động rõ ràng “Xác nhận hoàn thành ca” sau khi đã báo đủ kết quả các đơn ca trước.
Đơn tạo mới vẫn được tạo/chỉnh thông tin và chờ bàn giao, chỉ thao tác bàn giao ca mới bị chặn.

NGỮ NGHĨA CA
- Tận dụng handoverBatch làm ca giao nếu phù hợp; mỗi ca có batchId, tenant/branch, records,
  handedOverAt, status open/completed/voided, completedAt/completedBy và event history.
- Hoàn thành CA nghĩa là đã báo đủ kết quả giao của các đơn (khách nhận hoặc cần trả,
  không còn unresolved). Không đồng nghĩa mọi hàng hoàn đã về shop hay COD đã đối soát thực thu.
- Hàng đã báo cần trả vẫn theo dõi Chờ trả hàng riêng; không bắt nhận hoàn/nhập kho để đóng ca.
  Không tự received/restocked/accepted hoặc xác nhận khách nhận toàn bộ để vượt chặn.
- Cancelled terminal không chặn đóng ca và không yêu cầu xác nhận hàng ở đâu theo policy đã chốt.
- Không mở/đóng theo ngày tự động: ca qua nửa đêm vẫn mở đến khi người dùng xác nhận.
- Scope một shipper trong cùng company+branch trên dữ liệu local hiện có, không khóa chi nhánh khác.
  Không tuyên bố khóa đa máy khi dữ liệu còn cục bộ.

1. CHẶN BÀN GIAO
- Khi bấm Bàn giao shipper trong Chờ bàn giao: kiểm tra ca open và toàn bộ đơn đang giao
  thuộc tenant/branch, không chỉ các dòng đang lọc/hiển thị.
- Nếu còn ca open: không tạo batch, không đổi record/revision/selection thành handed_over,
  không tăng count hoặc ghi event handover mới.
- Thông báo dễ hiểu: “Ca giao trước chưa hoàn thành. Vui lòng xác nhận kết quả và hoàn thành ca
  trước khi bàn giao ca mới.” Kèm số ca/ngày/số đơn chưa báo kết quả và nút “Xem ca đang giao”.
- UI có thể disable CTA với lý do rõ ràng và link xem ca; khi dữ liệu stale ở UI, service vẫn chặn.
- Trạng thái checked/selection đơn chờ nên giữ để sau đóng ca quay lại không phải chọn lại.

2. XÁC NHẬN HOÀN THÀNH CA
- Trong Đang giao hiển thị card ca open: ngày giờ bàn giao, số đơn, số đã có kết quả,
  số chưa báo, list/link đúng các hóa đơn còn thiếu và nút “Xác nhận hoàn thành ca”.
- Khi vẫn có unresolved/ca có dữ liệu không xác minh được: không cho hoàn thành, chỉ rõ đơn cần
  cập nhật. Cho mở Chi tiết để Khách nhận toàn bộ hoặc Báo hoàn/ghi số lượng thực tế.
- Khi tất cả đơn còn hiệu lực đã có kết quả đầy đủ: người dùng bấm xác nhận, lưu completedAt/actor/event,
  không cần chỉnh MISA. Không tự đóng ca chỉ vì các record vừa ra khỏi tab Đang giao.
- Vẫn phải truy cập card ca open khi tab không còn dòng isInDelivery (mọi đơn đã có kết quả),
  tránh mất nút xác nhận đúng lúc cần bấm. Đếm “Đang giao” có thể là 0 nhưng card ghi chờ đóng ca.
- Đóng xong refresh UI/header và mở khóa Bàn giao; lựa chọn ca mới giữ nguyên, chưa tự bàn giao
  chỉ vì vừa đóng ca. Người dùng chủ động bấm Bàn giao ca mới.
- Batch chỉ gồm đơn hủy/đã hoàn tác: không khóa vĩnh viễn; normalize voided nếu thực sự không còn
  bàn giao hiệu lực, lưu reason/history, không sinh ca giao mới giả.

3. TRANSACTION VÀ RACE
- Implement guard ở store.handoverBatch trong CÙNG readwrite transaction kiểm tra open batch+
  records và commit batch mới. Không chỉ check async ở UI rồi ghi ở transaction khác.
- Đọc open batch scope tenant và records liên quan trong transaction; kiểm tra cả dữ liệu legacy
  chưa có status. Hai tab gửi hai opId khác nhau đồng thời chỉ một ca mới được tạo.
- Idempotent replay cùng operationId của batch ĐÃ COMMIT phải trả kết quả cũ trước guard ca mở,
  không chặn chính thao tác retry vì batch đó vừa được tạo.
- closeShift cũng transaction/revision/operationId; hai tab đóng một ca không nhân event,
  actor/time đúng, không cho đóng khi tab khác vừa thay kết quả trở lại chưa rõ.
- Domain cung cấp helper chung tính điều kiện ca/đơn, UI/service dùng cùng semantics.
- Error có code rõ (ví dụ PREVIOUS_DELIVERY_SHIFT_OPEN), payload chỉ metadata cần cho UI.
- Chặn cả đường service PD_HANDOVER_BATCH hoặc action thực tế tương ứng, không chỉ button.
- Hoàn tác kết quả sau đóng ca: không tự xóa event hoàn thành. Nếu cần mở lại, thao tác riêng
  có lý do; nếu đã có ca mới open thì chặn tạo hai ca open, nêu xử lý conflict rõ ràng.

4. LEGACY / BACKUP
- Batch cũ thiếu status nhưng còn records đang giao/unresolved: derive open, không cho bàn giao lách luật.
- Batch cũ đã có đủ kết quả, không còn đơn đang giao: có thể migrate historical completed với source
  'legacy_inferred', không bịa completedBy/giờ thực; document để không bắt đóng mọi ca lịch sử.
- Nếu nhiều ca cũ cùng còn đơn unresolved, hiển thị tất cả để xử lý và chặn ca mới cho đến khi đóng hết.
- Record handed_over còn unresolved mà thiếu batch: đưa vào nhóm “Ca cũ cần hoàn tất” hoặc batch
  migration traceable; không bỏ qua để guard cho bàn giao mới. Không bịa thời gian bàn giao.
- Backup/restore giữ status/events hoàn thành; restore không tạo lại open từ completed hoặc bỏ qua
  xung đột ca mở. Giữ snapshot COD/báo cáo Tổng đơn giao theo ngày bàn giao, không đổi ngày báo cáo
  thành ngày đóng ca.

5. TEST NGHIỆM THU
- Ca A có 2 đơn chưa KQ, ca B chọn 3 waiting → chặn, không có bất kỳ write/event handover mới.
- Báo xong 1/2 vẫn chặn; báo đủ 2/2 nhưng chưa confirm close vẫn chặn và card nút đóng còn thấy.
- Xác nhận close A → bàn giao B thành công, A history/completedAt không đổi.
- Đơn ca A báo cần trả nhưng chưa nhận hoàn: đóng ca được khi đủ KQ, Chờ trả vẫn giữ nguyên;
  không tự nhận hoàn/nhập kho/giả thanh toán COD.
- Đơn hủy không chặn; batch voided toàn bộ có thể bàn giao mới theo policy rõ ràng.
- UI filter/search/date không che blockers; đơn mới tạo trong ca A vẫn waiting.
- Gọi service trực tiếp vẫn chặn; 2 tab handover đồng thời khác opId một thành công một chặn;
  retry cùng opId replay thành công, không tạo ca/event lần hai.
- Race close/report outcome/handover/undo; reload/worker restart/backup giữ đúng lock.
- Legacy batch thiếu status, nhiều ca mở, orphan handed_over không bị lọt guard.
- Regress đầy đủ shipping-info editor, receiver nullable/COD/history, nhận hoàn đủ hoàn tất không
  nhập kho, hủy terminal, Tổng đơn giao và read-only refresh.
- Test gọi implementation thật/repository transaction và UI handlers, không chỉ copy điều kiện;
  mock engine phải mô phỏng serialization hoặc có test IndexedDB thật cho race liên tab.
- Không giao dịch MISA thật để test; phân biệt test pass và quan sát browser thật.

VERSION VÀ BÀN GIAO
- Theo AGENTS.md: tăng patch manifest.version từ bản thực tế một lần cho đợt code này,
  hiển thị version động, CHANGELOG/README/implementation-notes có hướng dẫn đóng ca.
- Nếu bản hiện tại vẫn 1.0.6 thì thành 1.0.7, nếu đã cao hơn thì tăng từ bản mới, không hardcode.
- Báo file thay đổi, test/kết quả và version cũ→mới; Reload extension rồi F5 các tab MISA.
Triển khai giữ công việc trước, không chỉ trả lời kế hoạch.
```
