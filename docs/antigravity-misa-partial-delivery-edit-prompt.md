# Prompt: cập nhật MISA khi khách nhận một phần

Mẫu mới đã đối chiếu ngày 15/12/2026, không chứa token trong tài liệu này.

```text
Tiếp tục triển khai tại D:\FPT\project\support_cobodenim\toolCalcCTV.
Đọc AGENTS.md nếu có, git status/diff, code thật và implementation notes trước khi sửa.
Không ghi đè thay đổi người dùng, không tự commit/push, không tạo/sửa/hủy hóa đơn MISA thật để test.
Yêu cầu là triển khai tích hợp để shop tự xác nhận khi dùng, không chạy lại mẫu fetch để thử.

MỤC TIÊU
Trong Chi tiết/Cập nhật giao hàng: đơn gốc gửi 2 món, khách nhận 1, cần trả 1.
Cho preview rồi chủ động bấm xác nhận cập nhật hóa đơn MISA, sau đó đọc lại xác minh.
Giữ nghĩa vụ trả hàng vật lý trong extension, không coi sửa hóa đơn là đã nhận hoàn.
Đơn ban đầu không tick Giao 1 phần vẫn xử lý được với lý do ngoại lệ theo luồng hiện có.

BẰNG CHỨNG THỰC TẾ
- Request cũ: D:\FPT\project\support_cobodenim\api-sua-don\save-sync.txt.
- Request mới do người dùng cung cấp:
  C:\Users\ADMIN\.codex\attachments\55912bfa-2534-4240-a097-8d9812a81911\Pasted text.txt
  Nếu đường dẫn attachment không đọc được, dùng schema/đối chiếu bên dưới, không yêu cầu token mới.
- Hai request cùng RefID và cùng RefDetailID; endpoint:
  POST /salecloud/uploadg1/SAInvoice/save-sync
  Body JSON có UploadData là chuỗi JSON của array hóa đơn.
- EditMode=2, RefType=550, PaymentStatus=3, FunctionInvoice=6 trong cả hai mẫu.
  FunctionInvoice=6 không đủ để phân loại hủy; mẫu sửa này có dòng hàng và không phải request hủy.
- Dòng đơn giá 2700000:
  Quantity 2 → 1; Amount/TotalAmount 5400000 → 2700000;
  QuantityReturned vẫn 0, EditMode=2.
- TotalItemAmount/TotalAmount/CashAmount/ReceiveAmount/TotalActualAmount: 5400000 → 2700000.
- SAInvoicePayments: PaymentType=1, Amount 5400000 → 2700000, EditMode=2.
- EditVersion thay đổi, phải dùng phiên bản mới đọc được, không copy từ file mẫu.
- Các trường đáng chú ý: TotalQuantity trong request mới là 2 dù dòng Quantity=1;
  TotalItem mới=1; BillPayAmount mới=5400000 dù TotalAmount=2700000.
  Không khẳng định ý nghĩa/công thức TotalQuantity/BillPayAmount từ tên trường.
  Các trường khác thay đổi: CashAmountFinish, RemainAmount, CustomerReturnAmount, CompleteInvoiceDate.
- Response người dùng xác nhận của thao tác giảm 2→1:
  {"Code":200,"Data":{"RefNo":"<số hóa đơn tương ứng>"},"Total":0,"Success":true,"OtherData":[]}
  Response không có RefID/chi tiết số lượng, không đủ chứng minh số lượng/tổng tiền sau cập nhật.
- Các file api-sua-don chứa request phụ validate tồn kho, serial/debt/options/layout/addpoint/sync.
  Không coi mọi request trong Network đều bắt buộc phát lại; không chạy addpoint/sync/write phụ
  nếu chưa chứng minh cần thiết, vì có thể tạo tác động lặp.
- Đây là sửa hóa đơn, không phải mẫu lập phiếu trả hàng. Chưa có bằng chứng tác động nhập/xuất kho,
  công nợ, điểm hoặc thu/hoàn tiền thực tế; không tuyên bố chúng tự được xử lý đầy đủ.

1. KHẢO SÁT VÀ GIỚI HẠN HỖ TRỢ
- Tạo adapter mutation riêng, tách interceptor tạo mới/hủy. Không hardcode token/ID/giá/mã hóa đơn.
- Đọc mẫu để tìm schema, không thực thi fetch trong file; không copy raw dữ liệu khách/headers vào tests/log.
- Mẫu hiện chứng minh một dòng hàng, số lượng 2→1, một payment tiền mặt, không giảm giá/thuế/đặt cọc
  trong trường hợp đơn giản. Bản đầu giới hạn support envelope vào dữ liệu đã xác minh.
- Nếu chưa xây được payload nhất quán từ dữ liệu đọc mới (nhất là trường legacy lệch tổng),
  chưa được gửi mutation trên POS: hoàn thành UI/outbox/mock rồi nêu chính xác cần mẫu getdetail
  trước/sau hoặc bằng chứng chuyển đổi nào. Không đoán các trường tiền để gọi API.
- Giảm về 0, xóa hẳn dòng, combo, nhiều dòng, khuyến mãi, VAT, trả trước, ghi nợ, thanh toán kết hợp,
  serial/lô, điểm/voucher và đơn đã trả trước đó cần mapping có bằng chứng riêng; chặn mutation
  với thông báo sửa trực tiếp trên MISA nếu chưa hỗ trợ. Vẫn cho ghi nhận giao thực tế local.

2. LUỒNG UI CÓ CHỦ ĐÍCH
- Nhập acceptedQty/returnExpectedQty trong bảng; kiểm tra identity dòng và số lượng hợp lệ.
- Nút “Cập nhật hóa đơn MISA” mở preview trước/sau: số HĐ, từng SKU/size,
  số gốc → số giữ trên hóa đơn, tổng hóa đơn/payment dự kiến, món cần mang về.
- Không tự gọi API khi gõ hoặc khi chỉ muốn lưu ghi nhận hàng local.
- Cần kết quả đầy đủ trên các dòng bị sửa, không mặc định chưa báo là khách từ chối.
- Không tự quy đổi tổng tiền dựa vào giá CTV, COD đã khai báo hoặc chia tỷ lệ tổng đơn.
- Giữ COD giao hàng đã khai báo riêng với tổng hóa đơn MISA; nếu cần điều chỉnh COD thì preview
  riêng và cho người dùng xác nhận. Không tự cộng phí ship extension vào DeliveryAmount MISA.

3. ĐỌC MỚI / VERSION / PAYLOAD
- Trước preview và ngay trước gửi, đọc đúng hóa đơn qua API đọc đã có; verify company/branch/RefID/RefNo,
  trạng thái chưa hủy, snapshot dòng và EditVersion. Nếu thay đổi thì yêu cầu đối chiếu preview lại.
- Không dùng dữ liệu cũ của invoice hoặc EditVersion từ request mẫu.
- Xây DTO mutation có whitelist/schema đã kiểm chứng; không spread bừa response getdetail
  sang body save-sync rồi giả rằng hai schema giống nhau. Giữ trường bắt buộc đúng ngữ nghĩa.
- Xử lý discount/payment/amount trong support envelope bằng module riêng có test; fail-closed
  nếu không đủ dữ liệu. Không sửa Quantity đơn lẻ mà giữ tiền không khớp.
- Request dùng auth phiên hiện tại và tenant hiện tại bằng cơ chế đã có; không log credential.
- Serialize thao tác cùng RefID, chặn click đôi/revision stale. Một HTTP request không chứng minh
  hệ thống MISA có idempotency; không khẳng định operationId local ngăn được write lặp ở server.

4. OUTBOX, NETWORK VÀ ĐỐI CHIẾU
- Lưu operation bền vững trước gửi: opId, tenant/refId, before snapshot/version,
  intended after, accepted/return expected local, status, actor/time/reason, tối thiểu cần recovery.
- Status tối thiểu: prepared / sending / remote_uncertain / remote_succeeded_pending_verify /
  verified / failed xác định. Không lưu token trong outbox/backup.
- HTTP 2xx + Success true + Code 200 + đúng RefNo mới là ack; đọc getdetail lại để verify
  Quantity, dòng hàng, tổng/payment và version. Không chỉ đọc response RefNo rồi báo hoàn tất.
- Network timeout/malformed response/lỗi đọc lại: giữ pending và nút “Kiểm tra kết quả”,
  không tự resend hoặc chỉ dẫn bấm lại trước khi đọc trạng thái hiện tại.
- Nếu readback đã bằng intended after, commit local như thành công dù response trước mất.
- Nếu khác before và intended, đánh dấu conflict, không tự ghi đè hoặc rollback MISA.
- Remote thành công local DB lỗi: recovery hoàn tất local từ outbox; không gửi sửa MISA lần hai.
- API thành công và local hàng trả phải được ghi nhận có audit; mọi phần chưa đồng bộ có trạng thái rõ.

5. BẢO TOÀN NGHĨA VỤ HÀNG
- sentQty snapshot gốc vẫn 2; accepted=1, returnExpected=1, received=0 khi chưa nhận về.
- Sau MISA Quantity=1 không ghi đè sentQty thành 1 hoặc xóa dòng gốc cần thu hồi.
- Lưu snapshot MISA mới riêng và event expected amendment. Reconcile nhận biết thay đổi có chủ đích,
  không báo mismatch vĩnh viễn do chính thao tác này, vẫn phát hiện sửa ngoài không mong đợi.
- Hàng về thì xác nhận theo luồng hiện tại; không tự ghi nhập kho thêm vì chưa biết MISA sửa đơn
  đã ảnh hưởng tồn như thế nào. Thể hiện trạng thái xác minh nếu cần, tránh nhập lại kho hai lần.
- Interceptor save-sync quan sát mutation từ extension không được tạo hồ sơ mới, reset draft đang
  lên đơn khác hoặc biến request sửa thành hủy. Dedup theo company/branch/RefID và source/context.
- Đơn hủy vẫn terminal theo yêu cầu đã chốt; chặn mutation trên hóa đơn cancelled.

6. TEST
- Fixture giả mô phỏng before qty2/after qty1 và response RefNo, không chứa dữ liệu khách/token.
- Test DTO/mapping từ read model, case TotalQuantity/BillPayAmount legacy không bị đoán,
  version conflict, tenant/ref mismatch và trường ngoài support envelope đều bị chặn.
- End-to-end mock: preview → outbox → write mock → readback → local event;
  sentQty=2 vẫn giữ, accepted1/return1/received0; payment/amount đúng trong case hỗ trợ.
- Click đôi, mất mạng sau server save, HTTP200 Success false, readback trễ/sai, local DB fail,
  reload/worker restart, external edit, retry chỉ kiểm tra không resend mù.
- Không tick Giao 1 phần vẫn báo ngoại lệ và sửa được nếu đủ điều kiện; không auto gọi khi nhập số.
- Mutation không gây auto-capture nhầm giỏ khác; record/handover/sender/receiver/COD không mất.
- Hồi quy hủy terminal/bàn giao/nhận hoàn/backup. Tests dùng production code, không copy logic.
- Không chạy mutation MISA thật để nghiệm thu. Phân biệt mock pass và quan sát POS thật.

BÀN GIAO
Triển khai các phần đủ bằng chứng, cập nhật notes/README và tests.
Nếu thiếu mapping để write đúng, bàn giao UI/read-only/preview/outbox đã làm và ghi chính xác
điều kiện write còn bị chặn; không giả “đã sửa MISA được” chỉ vì có endpoint/response.
Nêu support envelope, kết quả test, tác động kho/công nợ nào chưa xác minh và thông tin tối thiểu cần thêm.
Không chỉ trả lời kế hoạch và không mở rộng kế toán/hoàn tiền tự động.
```
