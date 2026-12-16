# Prompt: đọc MISA thấy hủy thì chuyển hủy ngay ở mọi trạng thái

```text
Sửa extension tại D:\FPT\project\support_cobodenim\toolCalcCTV.
Đọc AGENTS.md nếu có, git status/diff, code refresh hiện tại và notes trước khi sửa.
Không ghi đè thay đổi người dùng, không tự commit/push, không gọi mutation MISA để test.

YÊU CẦU
Hóa đơn đã bị hủy trực tiếp trên MISA, dù extension đang Chờ bàn giao/Đang giao/Chờ trả/
Chờ nhập kho/Hoàn tất, khi bấm “Cập nhật từ MISA” phải tự chuyển local sang “Đã hủy”.
Không yêu cầu xác nhận hàng ở đâu, không bàn giao lại, không tạo banner đối soát đơn hủy.

BẰNG CHỨNG API ĐỌC VỪA KIỂM TRA THỰC TẾ NGÀY 15/12/2026
- GET /salecloud/backendg1/api/v1/SAInvoice/getdetail?refId=<RefID đúng record>
- Đã gọi đọc hóa đơn trong mẫu api-sua-don/save-sync.txt, cùng hóa đơn người dùng xác nhận hủy.
- HTTP 200, JSON Success:true, Code:200, Data.FooterSAInvoiceDetail có đúng RefID.
- Footer.PaymentStatus = 4.
- Footer.FailedOrReturnBill=false; WaitingOrDeliveryBill=false; CanceledSaveBill=false.
- Footer có trường CancelReson. Không cần dùng giá trị lý do hay dữ liệu khách trong fixture.
- CanceledSaveBill=false KHÔNG phủ nhận việc hủy trong trường hợp đã quan sát.
- Request hủy trước đó cũng có PaymentStatus4, IsChangePaymentStatus:true, FunctionInvoice6,
  response Success:true/Code200/Data:{}; nhưng nút refresh không được phụ thuộc việc từng
  bắt request hủy hoặc response hủy trong browser. Phải xử lý từ kết quả đọc hiện tại.
- Scope dữ liệu đã xác minh là SAInvoice/getdetail của shop/backendg1; không tuyên bố mọi
  PaymentStatus4 ở mọi loại API đều là hủy. Tạo status normalizer có context/schema rõ ràng.

CODE CẦN KIỂM TRA
- partial-delivery/misa-adapter.js: readInvoiceDetailSafe.
- content/content.js: refresh coordinator/PD_REFRESH_FROM_MISA integration.
- partial-delivery/domain.js: refresh snapshot, normalize invoice, confirmCancel, filters/count.
- partial-delivery/store.js/service-worker.js: transaction refresh record/history.
- Luồng hiện giữ record đã cancelled khi refresh, nhưng cần nhận diện record active → cancelled
  từ footer vừa đọc, không chỉ bảo toàn cờ cũ.

THỰC HIỆN
1. Normalize getdetail cả footer object/array, giữ PaymentStatus và status evidence vào read snapshot.
   Không làm mất trường này khi dựng snapshot tối thiểu; không đọc top-level PaymentStatus nếu nó ở footer.
2. Xác minh success/schema/company/branch/RefID/RefNo theo context trước cập nhật local.
   Dùng RefID stable là chính; thiếu RefNo thì không tự báo mismatch giả do normalizer sai.
3. Khi evidence getdetail xác nhận PaymentStatus4 theo mapping đã kiểm tra, chuyển cancelled
   trong cùng transaction refresh snapshot + event + revision, source='misa_read_refresh'.
   Có thể mở rộng confirmCancel source whitelist cho nguồn này, không ghi nhầm manual_staff_confirm.
4. Nhánh hủy ưu tiên trước validation/chênh lệch dòng hàng, sent quantity, handover,
   needsReconciliation hoặc completed. Các thuộc tính đó không được chặn ghi nhận hủy.
   Dữ liệu danh sách dòng có thể vẫn còn sau hủy; đừng dùng việc còn SAInvoiceDetails để coi active.
5. Giữ snapshot/batch/số lượng/hàng/history gốc, không giả received/restocked/accepted,
   không xóa record hoặc gọi nhập kho. Cancelled terminal theo policy đã chốt.
6. Sau commit tự refresh chi tiết/bảng/header/count/badge, hiện “Đã hủy” ngay;
   loại khỏi Chờ bàn giao/Đang giao/Chờ trả/Chờ kho và số cần xử lý, chỉ ở Đã hủy/Tất cả.
   Chi tiết read-only nghiệp vụ, không nút bổ sung người nhận/bàn giao/báo hoàn/nhập kho/sửa sai.
   Không yêu cầu người dùng mở lại modal hay F5 để thấy thay đổi; badge về 0 thì ẩn.
7. Đơn cũ tạo/bàn giao trước khi cập nhật extension cũng chuyển đúng khi bấm cập nhật.
   Duplicate refresh cùng trạng thái không nhân đôi event nghiệp vụ; readback cũ đến muộn
   không làm sống lại record đã cancelled từ tab/sự kiện khác.
8. Timeout/401/403/JSON lỗi/Success:false/not_found không tự suy hủy; giữ record và cho Thử lại.
   Không bịa status nếu API không đủ evidence. Chỉ mapping status có bằng chứng mới xác nhận hủy.
9. Nút refresh chỉ đọc API MISA và ghi DB local; không gọi save-sync để hủy lại hoặc sửa hóa đơn.

TEST
- Fixture getdetail footer object và array: PaymentStatus4, CanceledSaveBill=false,
  dòng hàng vẫn còn → active chuyển cancelled, source misa_read_refresh đúng.
- Từ waiting/unknown/handed_over/chờ trả/chờ kho/completed đều chuyển; giữ lịch sử/quantity/batch.
- Sau refresh row/chi tiết/header/badge thay ngay, không banner/custody confirmation.
- Status active3 không tự hủy; missing status, sai invoice/branch, not-found, auth/network fail giữ dữ liệu.
- Double click, refresh lặp, cancellation từ tab khác, late response active không hồi sinh đơn hủy.
- Test spy transport bảo đảm không có mutation; gọi production mapper/coordinator/repo/UI handlers.
- Hồi quy refresh giá/dòng hàng active, bàn giao, hủy terminal, receiver nullable/COD/backup.
- Không tạo/hủy hóa đơn MISA thật để test; ghi rõ mô phỏng và bằng chứng đọc thực tế.

PHIÊN BẢN — BẮT BUỘC CHO ĐỢT NÀY VÀ CÁC ĐỢT SỬA CODE TIẾP THEO
- Đọc version hiện tại trong manifest.json, mỗi đợt thay đổi code bàn giao tăng patch ít nhất 1,
  ví dụ 1.0.0 → 1.0.1 → 1.0.2. Không hardcode quay về ví dụ nếu phiên bản thực tế đã cao hơn.
- Chỉ tăng một lần cho cả đợt thay đổi, không tăng theo từng file/test/retry. Đợt chỉ sửa tài liệu
  không cần tăng version. Giữ version theo định dạng số hợp lệ của Chrome Manifest V3.
- Không chỉ sửa version_name/README: phải tăng trường version thật để chrome://extensions
  hiển thị số mới sau Reload. Nếu có version_name thì cập nhật nhất quán hoặc bỏ nếu không cần.
- Trong header bảng Giao SG và popup quản lý extension hiển thị phiên bản đang chạy qua
  chrome.runtime.getManifest().version, không hardcode. Demo ngoài extension dùng fallback rõ ràng.
- Sau cùng kiểm tra manifest parse hợp lệ, hiển thị UI đúng version và ghi release note ngắn
  trong CHANGELOG.md: phiên bản, ngày, thay đổi chính, test đã chạy.
- Báo rõ phiên bản cũ → mới, thư mục extension cần load, hướng dẫn Reload extension rồi F5
  các tab MISA đang mở để content script nhận code mới. Không nói chỉ F5 POS sẽ reload extension.
- Ghi yêu cầu này vào hướng dẫn phát triển hiện có của repo/implementation-notes để những
  prompt sau không bỏ quên. Không sửa mã hay tăng version trong lượt chỉ viết prompt này.

BÀN GIAO
Triển khai code/tests/demo/README/notes, nêu mapping status và kết quả test.
Hướng dẫn reload extension+F5 POS một lần để nhận bản mới; sau đó với đơn cũ chỉ bấm
“Cập nhật từ MISA” là tự chuyển hủy, không cần xác nhận thêm. Không chỉ trả lời kế hoạch.
```
