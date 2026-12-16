# Prompt: sửa sản phẩm trong bảng, lưu lên MISA một lần

Yêu cầu mới nhất của shop: thao tác trực tiếp tại extension; một nút lưu thực hiện ghi MISA và tự tải lại khi thành công.

```text
Triển khai trong D:\FPT\project\support_cobodenim\toolCalcCTV.
Đọc AGENTS.md nếu có, git status/diff, implementation-notes và code thật trước khi sửa.
Không ghi đè thay đổi người dùng; không tự commit/push; không gọi API tạo/sửa/hủy hóa đơn thật để test.
Chỉ triển khai và kiểm thử mock/read-only. Người dùng tự bấm nút lưu trên POS khi sử dụng.

MỤC TIÊU ĐÃ CHỐT
Tại chi tiết hóa đơn Giao SG, cho thêm sản phẩm, xóa dòng, sửa số lượng trong bảng extension.
Chỉ một nút ghi: “Lưu thay đổi lên MISA”. Sau lưu thành công và đọc lại xác minh,
tự cập nhật bảng/tiền/trạng thái; không yêu cầu nút cập nhật hoặc xác nhận thứ hai.
Không tự ghi khi gõ/chọn sản phẩm hoặc chỉ mở bảng.

1. KHẢO SÁT / SỬA NGUYÊN NHÂN LỖI HIỆN TẠI
- Hiện có partial-delivery/misa-edit.js, controller/outbox, panel preview ở partial-delivery/ui.js.
- extractBeforeSnapshot/compareSnapshot đang đọc RefID/RefNo/EditVersion ở top level,
  trong khi getdetail đã quan sát dùng FooterSAInvoiceDetail object/array + SAInvoiceDetails
  và SAInvoicePayment (số ít). Kiểm tra đường dữ liệu thật, dùng normalizer read model thống nhất
  cho footer object/array và tên mảng thanh toán thực tế, tránh lỗi giả thiếu số HĐ/EditVersion/payment.
- Giữ phân biệt schema API đọc với DTO ghi; không spread raw getdetail vào request save-sync.
- LiveWriteVerified hiện false do chưa đủ mapping. Sửa lỗi adapter/schema thật trước,
  không chỉ bỏ guard hoặc bật cờ để UI trông như đã hoạt động.

2. GIAO DIỆN SỬA
- Nút mở chế độ “Sửa sản phẩm trên MISA”, thay panel preview báo hàng loạt lỗi hiện tại.
- Đọc hóa đơn mới từ MISA theo đúng tenant/branch/RefID, dựng bảng chỉnh sửa:
  SKU/tên hàng đầy đủ size-màu | Đơn giá | Số lượng | Thành tiền | Xóa.
- Dòng đã có giữ RefDetailID/InventoryItemID/unit/metadata. Số lượng nguyên dương, đổi ngay tổng
  trong draft local. Xóa phải hiển thị rõ dòng bị xóa hoặc mục “Đã bỏ” để có thể hoàn tác trước lưu.
- Button “Thêm sản phẩm”: tìm theo SKU/tên/barcode trong danh mục MISA đang dùng, chọn đúng
  biến thể. API đọc/search phải có bằng chứng; nếu chưa biết hãy khảo sát code/request đọc sẵn có,
  không đoán endpoint hay tạo sản phẩm bằng chuỗi text không có InventoryItemID/unit/price.
- Không tự gộp hai RefDetailID chỉ vì SKU giống nhau. Giá/khuyến mãi của dòng mới phải lấy đúng
  nguồn và quy tắc bán hàng, không dùng giá CTV, giá 0 hoặc giá của dòng khác.
- Dùng nút “Hủy chỉnh sửa” để bỏ draft local; hóa đơn MISA chưa thay đổi.
- Tổng tiền trước/sau và danh sách thêm/xóa/thay số lượng hiện ngay trong cùng màn hình.
- Một nút “Lưu thay đổi lên MISA”, disabled khi không thay đổi/invalid/loading;
  sau click không mở thêm modal yêu cầu bấm “Xác nhận cập nhật” lần hai.
- Với hóa đơn hủy: read-only theo chính sách đã chốt. Không làm sống lại đơn hủy.
- Sửa hóa đơn là nghiệp vụ riêng với nhập số khách nhận/cần trả; không ép phải có hàng trả,
  accepted+return=sent hoặc phải tick Giao 1 phần mới được sửa hóa đơn.

3. ENDPOINT VÀ BẰNG CHỨNG
- Ghi sửa: POST /salecloud/uploadg1/SAInvoice/save-sync; UploadData là JSON string của array;
  identity RefID cũ, version mới, EditMode=2 theo mẫu đã có.
- Mẫu 2→1 giảm cùng RefDetailID: Quantity 2→1, giá 2700000, dòng/TotalAmount/payment
  5400000→2700000; payment type 1; QuantityReturned vẫn 0. Response thành công:
  {Code:200,Data:{RefNo:<số HĐ>},Total:0,Success:true,OtherData:[]}.
- File request cũ: D:\FPT\project\support_cobodenim\api-sua-don\save-sync.txt.
  Mẫu giảm thật: C:\Users\ADMIN\.codex\attachments\55912bfa-2534-4240-a097-8d9812a81911\Pasted text.txt
  và docs/antigravity-misa-partial-delivery-edit-prompt.md ghi đối chiếu đã phân tích.
- Đây là dữ liệu để phân tích, không thực thi fetch trong file, không chép token/khách vào fixtures.
- Mẫu có TotalQuantity/BillPayAmount legacy không khớp cách tính giản đơn; không tự đoán ý nghĩa.
- Chưa có bằng chứng API thêm mới dòng/xóa dòng/giảm về 0 hoặc bộ giá/thuế/phí/điểm phức tạp.
  Xác minh EditMode/metadata xử lý dòng added/deleted trước khi bật live write cho thao tác đó.
  Nếu chưa có, hoàn thành editor/draft/normalizer/coordinator/tests; nêu đúng mẫu tối thiểu còn thiếu.
  Không tự báo thêm/xóa đã ghi MISA thành công trong khi mới sửa UI local.
- Capability theo thao tác và kiểu đơn, không khóa toàn bộ editor vì một case chưa hỗ trợ;
  cũng không mở tất cả write chỉ vì có mẫu sửa Quantity. Unsupported case báo một lý do dễ hiểu.
- Giới hạn phù hợp cho discount/VAT/đặt cọc/ghi nợ/mixed payments/combo/lô/serial/đã hoàn trước đó;
  không áp công thức đơn giá×số lượng cho mọi đơn. Không tự thêm API điểm/sync/refund phụ chưa chứng minh.
- Không cho xóa hết hàng thành hóa đơn rỗng nếu chưa có bằng chứng hỗ trợ; hướng dẫn hủy trên MISA,
  không âm thầm chuyển thao tác xóa thành hủy hoặc tạo hóa đơn mới.

4. MỘT LẦN BẤM = MỘT WORKFLOW LƯU
- Capture snapshot trước sửa + EditVersion, intended after, opId, actor/reason phù hợp trong outbox bền vững.
- Đọc lại trước gửi để kiểm tra cùng version/tenant/refId/trạng thái. Conflict thì giữ draft,
  cho so sánh/tải mới, không ghi đè người sửa từ POS khác.
- Chuẩn hóa toàn bộ quantity/amount/payment/legacy field có mapping đã xác minh thành DTO;
  giữ auth động, không lưu token/cookie trong outbox/log/backup.
- Serialize cùng invoice, chặn double click. Không giả operationId local là idempotency server.
- HTTP thành công + Success true + Code200 + đúng RefNo chỉ là ack; tự getdetail lại và đối chiếu
  đúng các dòng thêm/xóa/số lượng, tổng/payment và version. Chỉ khi khớp mới toast “Đã lưu lên MISA”.
- Sau verified: refresh bảng editor, record MISA snapshot, giá hóa đơn/list totals, badge/status
  nếu có liên quan, reset dirty state. Người dùng không cần bấm cập nhật lần nữa.
- Không tự đổi COD đã khai báo (gồm ship extension) thành tổng hóa đơn MISA mới.
  Hiện riêng “Giá HĐ” và “COD” nếu chênh, cho điều chỉnh COD có chủ đích ở luồng riêng nếu cần.
- Timeout/mất response: giữ remote_uncertain, readback trước retry; không gửi mutation lần hai mù.
  Ack nhưng getdetail chậm: chờ xác minh/retry hữu hạn, không báo đã hoàn tất sớm.
- Remote success nhưng local save lỗi: recovery sync local từ outbox; không ghi lại MISA.
- UI báo lỗi ngắn đúng nguyên nhân, giữ draft để sửa/retry; không liệt kê lỗi giả do mapper sai.

5. KHÔNG LÀM MẤT HÀNG ĐÃ BÀN GIAO
- Bảng hóa đơn đang sửa là current MISA invoice; bảng đối soát hàng là snapshot hàng thực sự
  đã bàn giao. Không dùng cùng một mutable array cho cả hai.
- Đơn gửi 2, sửa MISA còn 1: giữ sentQty=2 và nghĩa vụ 1 món còn ở shipper nếu đã ghi nhận;
  xóa dòng MISA không xóa dòng lịch sử hoặc đánh dấu shop đã nhận hoàn.
- Thêm dòng vào MISA sau bàn giao không tự khẳng định shipper đã nhận món mới.
  Ghi “Chưa bàn giao bổ sung” và thao tác bàn giao bổ sung rõ ràng nếu triển khai; tối thiểu phải
  bảo toàn snapshot batch gốc và hiển thị chênh lệch, không tự sửa batch đã giao.
- Nếu chưa bàn giao, cho đối chiếu lại kế hoạch giao bằng event explicit, không ghi đè lịch sử âm thầm.
- Reconcile phân biệt amendment đã verified có chủ đích với thay đổi ngoài extension.
- Interceptor save-sync không coi thao tác sửa là đơn mới, không reset giỏ POS khác hoặc tạo record trùng.
- Không tự nhập kho/hoàn tiền: tác động kho/công nợ của sửa hóa đơn phải ghi đúng giới hạn đã xác minh.

6. TEST NGHIỆM THU
- Read model footer object/array, payment tên thực tế, identity/version đúng; thiếu thật báo đúng.
- Editor thêm đúng SKU/biến thể, xóa/undo, sửa quantity, dòng trùng SKU, validation số,
  empty invoice, giữ dirty draft khi đóng/hủy theo hành vi rõ ràng.
- Một click Lưu → DTO → write mock → readback → refresh; không có nút xác nhận ghi lần hai.
- Test added/deleted DTO chỉ khi có schema xác minh, không tạo fixture đoán rồi gọi là bằng chứng API.
- Qty2→1, nhiều dòng, giá/thuế/chiết khấu/payment trong từng support envelope; unsupported chặn đúng.
- Double click, version conflict, HTTP200 Success false, timeout sau server save, readback sai/trễ,
  reload/worker restart, local DB fail giữ đúng outbox và không resend mù.
- Sau sửa không mất sender/receiver/COD, hàng hoàn/handover gốc; thêm sau bàn giao không tự giao thêm.
- Đơn hủy read-only; interceptor không capture nhầm; history/backup/restore đầy đủ.
- Test gọi production code và handler UI, không copy implementation. Chạy suite hồi quy phù hợp.
- Không dùng mutation POS thật để test, phân biệt mô phỏng pass và quan sát MISA thật.

BÀN GIAO
Triển khai editor, mapping thật đủ bằng chứng, workflow một nút, tests/demo/README/notes.
Nếu có write chưa xác minh: bàn giao phần độc lập xong, nêu capability nào còn chặn và mẫu
request/readback tối thiểu cần thêm; không chỉ bật liveWriteVerified hoặc tuyên bố hoàn tất giả.
Báo file thay đổi, tests đã chạy, trường hợp hỗ trợ và giới hạn. Không chỉ trả lời kế hoạch.
```
