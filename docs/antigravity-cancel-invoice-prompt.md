# Prompt: xử lý hóa đơn MISA bị hủy

Copy khối dưới vào Antigravity. Không chứa token hay dữ liệu phiên từ request người dùng.

```text
Tiếp tục sửa extension tại D:\FPT\project\support_cobodenim\toolCalcCTV.
Đọc AGENTS.md nếu có, git status/diff và các implementation notes/review liên quan trước khi sửa.
Không ghi đè các thay đổi người dùng, không commit/push tự động.

BUG THỰC TẾ
Shop đã hủy hóa đơn trên MISA nhưng hồ sơ Giao 1 phần vẫn hiện Chưa báo kết quả.
Code hiện lưu dữ liệu local; reconcile chủ yếu so sánh dòng hàng, chưa có lifecycle hủy.
Endpoint save-sync được dùng cho cả tạo hóa đơn và hủy, nên không được coi mọi success là tạo mới.

BẰNG CHỨNG REQUEST HỦY (đã bỏ thông tin phiên)
POST https://cobedenim.mshopkeeper.vn/salecloud/uploadg1/SAInvoice/save-sync
Body là JSON; UploadData là CHUỖI JSON của array:
{
  "UploadData": "[{\"RefID\":\"<invoice-id>\",\"RefType\":550,\"PaymentStatus\":4,\"IsChangePaymentStatus\":true,\"CancelDeviceType\":3,\"FunctionInvoice\":6,\"CancelDate\":\"<timestamp>\",\"CancelReson\":\"<reason>\"}]",
  "CompanyCode": "cobedenim",
  "BranchID": "<branch-id>",
  "ClientID": "SaleCloud",
  "CreatedDate": "<timestamp>"
}
Đây là bản lược bỏ trường không cần thiết; payload thật còn các trường manager/cashier/deposit/device.
Giữ đúng chính tả CancelReson trong adapter.
Request hủy không có SAInvoiceDetails. RefID là identity hóa đơn đã được tạo trước đó.

GIỚI HẠN BẰNG CHỨNG
- Mới có REQUEST hủy; chưa có response hủy tương ứng.
- Không dùng response tạo mới trước đây để khẳng định response hủy có cùng schema.
- Chưa chứng minh PaymentStatus=4 hay FunctionInvoice=6 dùng riêng cho hủy trong mọi ngữ cảnh.
  Phân loại dựa trên tổ hợp trường đã quan sát, scope endpoint, và loại thao tác; không chỉ một số đơn lẻ.
- Chưa có mẫu getdetail/list sau hủy. Không tự đoán trường trạng thái, không suy ra hủy từ lỗi mạng,
  hết phiên, response trống hay việc hóa đơn biến mất khỏi một trang phân trang.
- Không chạy lại fetch hủy, không tạo/hủy hóa đơn thật chỉ để test. Không cần token/cookie người dùng.

THAY ĐỔI CẦN LÀM
1. Tách phân loại save-sync: tạo/chốt, yêu cầu hủy, chưa biết.
   Parser MAIN chỉ chuyển whitelist tối thiểu: requestId, tenant, refId, operationKind,
   PaymentStatus/IsChangePaymentStatus/FunctionInvoice/CancelDate/CancelReson cần thiết.
   Không chuyển headers, thông tin đăng nhập, toàn bộ UploadData hoặc manager/cashier không cần thiết.
   Nhánh hủy không phụ thuộc toggle hay giỏ đang active. Dùng company + branch + RefID để tìm record.
   Không tạo record Giao 1 phần mới khi hủy một hóa đơn chưa được theo dõi.
   Không gửi request hủy sang controller tạo mới hoặc báo nhầm thanh toán mới thành công/thất bại.

2. Tách request hủy đang chờ và hủy đã xác nhận.
   Chỉ có request: lưu observation/pending phù hợp cho hồ sơ đã theo dõi và hiện
   “Đang xác minh hủy”, không tự chuyển thành Đã hủy.
   Chỉ xác nhận hủy khi có response thành công nghiệp vụ đã xác minh hoặc API đọc có trạng thái
   hủy rõ ràng đã có bằng chứng. Network error/HTTP lỗi/malformed response là chưa rõ kết quả.
   Response về phải map đúng requestId và tenant/refId; không gắn theo đơn hiện đang mở.
   Nếu thiếu response thật: làm parser/lifecycle/UI/storage/tests mock xong, ghi rõ nhánh xác nhận
   còn chờ schema và không giả bật nhánh đó trên POS. Yêu cầu đúng Response của request hủy đã có,
   không yêu cầu hủy thêm đơn để lấy mẫu.

3. Domain phân biệt hai trục độc lập:
   - Trạng thái hóa đơn MISA: active / cancel_pending_verification / cancelled / unknown.
   - Nghĩa vụ hàng thực tế: chưa rõ / đang giao / chờ trả / chờ nhập kho / đã đối soát.
   Hủy hóa đơn không đồng nghĩa hàng đã về shop, không tự set accepted/received/restocked,
   không tự nhập kho/hoàn tiền, không xóa record hoặc lịch sử.

4. UI khi hủy đã xác nhận:
   - Badge “Đã hủy trên MISA”; có thể có tab/bộ lọc Đã hủy và vẫn hiện trong Tất cả.
   - Bỏ khỏi nhóm Chưa báo kết quả giao hàng thông thường; không để lẫn như đơn active.
   - Nếu còn hàng cần thu hồi, vẫn xuất hiện ở nhóm thu hồi hàng/chờ trả và được tính trong
     cảnh báo hàng chưa về. Một hồ sơ có thể có trạng thái hóa đơn Đã hủy và nghĩa vụ hàng chưa xong.
   - Hiện tại toggle lúc tạo không chứng minh đã giao shipper. Nếu chưa có thông tin hàng ở đâu,
     phải để nhân viên xác nhận “Hàng chưa giao, đang ở shop” hoặc “Hàng đã giao/cần thu hồi”,
     lưu actor/time/reason. Không tự coi các bộ đếm 0 là hàng chưa giao.
   - Nếu người dùng xác nhận chưa giao và không có lịch sử mâu thuẫn, cho lưu trữ/đóng theo dõi
     kèm lý do, không giả ghi nhận khách nhận toàn bộ hoặc shop nhận hoàn.
   - Nếu hàng đã giao, giữ đối soát thực tế và cảnh báo đến khi xử lý đủ; xác nhận nhập kho thủ công
     phải phản ánh thực tế, vì thao tác hủy MISA có thể đã ảnh hưởng tồn kho và chưa được xác minh.
     Không hướng dẫn nhập lại kho lần hai tự động.
   - Đếm các nhóm/hoàn tất/huy hiệu nhất quán, không bỏ sót nghĩa vụ hàng của đơn hủy.

5. Những đơn đã hủy TRƯỚC KHI reload/cài bản mới:
   - Thêm nút Kiểm tra trạng thái MISA/đối chiếu, refresh có kiểm soát cho hồ sơ đang theo dõi.
   - Cần bằng chứng API đọc trạng thái sau hủy trước khi làm tự động.
   - Sửa catch(() => null) trong reconcileWithMisa: tách lỗi đọc/hết phiên/mất mạng với
     phản hồi hợp lệ cho biết không tìm thấy. Ngay cả not-found cũng không đủ tự khẳng định hủy.
   - Nếu chưa xác minh được trạng thái từ API đọc, hiện “Chưa xác minh”; có thể cho ghi nhận thủ công
     “Nhân viên xác nhận đã hủy trên MISA” với lý do/actor/time/source manual, tuyệt đối không ghi
     như xác nhận tự động từ MISA. Vẫn phải xử lý nghĩa vụ hàng riêng.

6. Storage/backward compatibility:
   - Record cũ thiếu trường mới mặc định unknown/active-unverified theo semantics được ghi rõ,
     không migrate hàng loạt sang cancelled. Có migration/schema version cho backup phù hợp.
   - Dùng operationId/revision và transaction: retry/duplicate event không nhân đôi lịch sử,
     không làm mất kết quả nhận/trả hàng đã có. Pending hủy bền vững qua reload/worker restart.
   - Giữ snapshot gốc và thêm event yêu cầu hủy/xác nhận hủy/đối chiếu/đóng thủ công tương ứng.

TEST NGHIỆM THU
- Parser request hủy hai lớp, không có SAInvoiceDetails; không vào nhánh tạo mới.
- Hủy record đang theo dõi khi toggle OFF/đang mở giỏ khác vẫn map đúng RefID.
- Hủy hóa đơn chưa theo dõi không tạo record mới.
- Chỉ gửi yêu cầu nhưng chưa có response: chưa được tự kết luận Đã hủy.
- Hủy thất bại nghiệp vụ, mất mạng, lỗi HTTP, JSON lỗi, hết phiên: không xác nhận hủy sai.
- Xác nhận hủy thành công bằng schema đã xác minh; response lặp không ghi hai lần.
- Đơn hủy chưa giao được nhân viên xác nhận và lưu trữ có lịch sử.
- Đơn hủy hàng còn ở shipper vẫn nằm trong phần cần thu hồi; trả thiếu/trả nhiều lần không mất số lượng.
- Hủy sau khi đã nhận một phần/đã nhập kho: không tự reset bộ đếm hay nhập kho lần hai.
- Đơn đã hủy trước khi cập nhật extension: kiểm tra lại/ghi nhận thủ công có nguồn rõ ràng.
- Reload, worker restart, nhiều tab, backup/restore, migration record cũ và hồi quy auto tạo mới/CTV/F4.
- Test import implementation thật. Phân biệt fixture lỗi giả với bằng chứng thực tế.

BÀN GIAO
Cập nhật implementation notes và hướng dẫn shop xử lý đơn hủy đang hiển thị.
Nêu phần đã làm, test đã chạy, nguồn xác nhận hủy và response/schema còn thiếu nếu có.
Không chỉ trả lời plan; triển khai phần đã đủ bằng chứng, giữ fail-closed ở phần chưa xác minh.
```
