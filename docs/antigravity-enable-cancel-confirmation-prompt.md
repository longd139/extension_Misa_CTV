# Prompt bật xác nhận hủy tự động sau khi có response thật

Copy khối dưới vào Antigravity.

```text
Tiếp tục sửa extension tại D:\FPT\project\support_cobodenim\toolCalcCTV.
Đọc AGENTS.md nếu có, git status/diff và code hiện tại. Không ghi đè thay đổi người dùng,
không commit/push, không chạy lại request ghi dữ liệu MISA và không tạo/hủy đơn thật để test.

BẰNG CHỨNG MỚI
Người dùng vừa cung cấp RESPONSE của chính request hủy save-sync:
{"Code":200,"Data":{},"Total":0,"Success":true,"OtherData":[]}
Đây là response hủy thành công do người dùng xác nhận, không phải response tạo hóa đơn.
Request hủy trước đó đã được xác minh trên:
POST https://cobedenim.mshopkeeper.vn/salecloud/uploadg1/SAInvoice/save-sync
UploadData là chuỗi JSON của array chứa hóa đơn với RefID, RefType:550,
PaymentStatus:4, IsChangePaymentStatus:true, FunctionInvoice:6, CancelDate, CancelReson.
Không có SAInvoiceDetails. RefID lấy từ request; response hủy KHÔNG có RefID/RefNo.
Phạm vi bằng chứng là một hóa đơn trong request, uploadg1 ở đúng hostname shop.
Không tự bật uploadg2, batch hoặc đoán trạng thái API đọc hóa đơn sau hủy.

MỤC TIÊU
Khi MISA xác nhận hủy thành công, hồ sơ Giao 1 phần tương ứng tự chuyển sang
“Đã hủy trên MISA”, không bắt nhân viên xác nhận lại việc hủy.
Tình trạng hàng vật lý vẫn riêng: nếu chưa rõ hàng ở đâu, vẫn cần nhân viên xác nhận;
nếu shipper còn giữ hàng thì giữ danh sách thu hồi, không tự nhận hàng hoặc nhập kho.

CODE HIỆN CÓ ĐỂ KIỂM TRA
- partial-delivery/misa-adapter.js: capability cancelResponseVerified đang false;
  handleSaveSyncResponse đã có nhánh ctx.kind === 'cancel_request', kiểm tra httpOk,
  Success === true, Code === 200, dùng ctx.refId và gọi confirmCancel.
- content/injected.js đã parse operationKind và phát message request/response.
- content/content.js đã nối confirmCancel tới PD_CONFIRM_CANCEL.
- service-worker.js/store.js/domain.js đã có confirmCancel và source misa_auto_response.
Đánh giá lại implementation trước khi sửa; không chỉ bật cờ và kết luận hoàn tất.

YÊU CẦU TRIỂN KHAI
1. Kích hoạt xác nhận hủy tự động trong đúng capability uploadg1 đã quan sát;
   cập nhật chú thích/README/implementation-notes rằng đã có mẫu response thật trên.
2. Dùng requestId để map đúng request hủy → response, lấy company/branch/RefID từ context request.
   Không phụ thuộc toggle, tab/giỏ hiện tại, Data.RefNo hoặc Data.RefID trong response hủy.
   Không chuyển response hủy qua nhánh tạo hóa đơn và không tạo record nếu chưa được theo dõi.
3. Xác nhận khi HTTP thành công và JSON có Success === true, Code === 200.
   Chấp nhận Data: {} như mẫu thật; không đặt điều kiện Data.RefNo/RefID.
   HTTP lỗi/network error/JSON lỗi/Success false/Code khác: không xác nhận hủy thành công.
   Phân biệt hủy thất bại xác định và chưa rõ kết quả; giữ dữ liệu phục hồi khi chưa rõ.
4. Kiểm tra race: observeCancelRequest đang async không await; response có thể tới ngay.
   Đảm bảo confirmCancel không bị observeCancelRequest hoàn tất muộn ghi đè về pending,
   không mất event, không phát toast “đang xác minh” sau khi đã xác nhận thành công.
   Dùng transaction/ordering theo record hoặc promise context cần thiết, không chặn request MISA.
5. Bắt lỗi promise từ nhánh confirmCancel trong listener. Nếu DB lỗi sau khi MISA hủy thành công,
   lưu pending bền vững khi có thể, thông báo “MISA đã hủy, chưa cập nhật được theo dõi” và có retry;
   không hiện lỗi thanh toán hoặc yêu cầu gửi lại thao tác hủy.
6. Dedup/revision/operationId bảo đảm duplicate/retry không ghi event hủy hai lần,
   không mất kết quả giao/nhận hàng cũ; thao tác manual hủy trước rồi auto tới phải idempotent.
7. Sau commit local thành công: refresh record/chi tiết/list/badge đang mở, hiện Đã hủy trên MISA,
   loại khỏi Chưa báo kết quả thông thường, giữ trong Tất cả/Đã hủy và các nhóm thu hồi còn nghĩa vụ.
   Không reset số lượng, không xóa lịch sử, không tự coi là hàng đã về hoặc nhập kho.
8. Những đơn Đang xác minh hủy từ TRƯỚC bản cập nhật:
   Response cũ không còn trong memory không thể tự gắn bằng một mẫu JSON chung.
   Không bulk-confirm mọi pending chỉ vì mới bật cờ. Nếu chưa có API đọc trạng thái đã xác minh,
   giữ lối xác nhận thủ công cho đơn cũ và hướng dẫn rõ. Không yêu cầu hủy lại hóa đơn.

TEST
- Dùng fixture tự tạo khớp response thật Data: {}, không chứa dữ liệu khách/token.
- Test mặc định production capability đã bật, KHÔNG chỉ inject cancelResponseVerified:true vào test.
- Request hủy → interceptor → bridge → controller → repository → domain: record chuyển cancelled,
  event source misa_auto_response, đúng tenant/RefID, dù toggle OFF/đang mở giỏ khác.
- create response có RefNo vẫn vào luồng tạo, cancel response Data {} chỉ vào luồng hủy.
- Hủy record chưa theo dõi không tạo mới; nhiều request song song không gắn nhầm response.
- Success false, Code lỗi, HTTP lỗi, mất mạng, JSON lỗi không bị xác nhận hủy.
- Duplicate, manual rồi auto, observe chậm/response nhanh, DB fail/retry/reload/worker restart.
- Hàng chưa giao/đang ở shipper/đã nhận một phần: không mất nghĩa vụ hàng hay tự nhập kho.
- Pending cũ không có response xác thực không được tự xác nhận hàng loạt.
- Chạy test_cancel_invoice.js, test_save_sync_auto_capture.js, test_partial_delivery.js và hồi quy
  phù hợp. Ghi đúng fixture nào thiếu, không báo pass giả hoặc phục hồi dữ liệu người dùng tự ý.

BÀN GIAO
Triển khai phần đã được giao, cập nhật notes/README, báo file thay đổi và test/kết quả.
Phân biệt mock pass với đã quan sát trên POS thật. Hướng dẫn reload extension và F5 POS;
không tạo đơn thật để thử. Nêu rõ đơn hủy mới tự cập nhật, đơn pending cũ có thể cần xác nhận thủ công.
Các lỗi auto-create trong docs/giao-1-phan-auto-capture-review.md không tự được coi đã sửa
bởi bản cập nhật xác nhận hủy này.
```
