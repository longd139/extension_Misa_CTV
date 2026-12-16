# Prompt bổ sung nguồn thông tin CTV cho Giao SG

Copy khối dưới vào Antigravity.

```text
Tiếp tục sửa tại D:\FPT\project\support_cobodenim\toolCalcCTV.
Đọc AGENTS.md nếu có, git status/diff và docs/giao-sg-review.md; không ghi đè thay đổi
người dùng, không commit/push, không chạy request ghi MISA.

BẰNG CHỨNG API ĐỌC KHÁCH MỚI ĐƯỢC KIỂM TRA THỰC TẾ
GET /salecloud/backendg1/api/v1/Customer/get-list-by-customerid
Query: CustomerID=<khách đang chọn>, BranchID=<chi nhánh hiện tại>, listRefID=
HTTP 200, JSON Code:200, Success:true, Data là object.
Với khách có thông tin, Data có:
  CustomerID: string
  CustomerName: string
  CustomerTel: string
  Address: string
Ngoài ra còn các trường công nợ và SAInvoiceDebitReceipt KHÔNG cần cho form giao hàng.
Với khách TEST đã kiểm tra trước đó, Data có CustomerID, Address:"" nhưng KHÔNG có
CustomerName/CustomerTel. Vì vậy thiếu trường là trường hợp thực tế, không phải schema luôn đầy đủ.
Không hardcode ID khách mẫu, ID chi nhánh hay token. Lấy phiên/chi nhánh động bằng cơ chế hiện có.

MỤC TIÊU
Button “CTV/khách đang chọn trên POS” trong form Giao SG lấy tên/SĐT/địa chỉ làm NGƯỜI GỬI.
NGƯỜI NHẬN nhập riêng, không tự đổi. Giữ mọi nghiệp vụ phí ship/COD, hủy và theo dõi hàng.

THỰC HIỆN
1. Thay getPosCustomer hiện chỉ trả tên và tel/address rỗng bằng nguồn dữ liệu async đã xác minh.
   Map CustomerName → sender.name, CustomerTel → sender.tel, Address → sender.address,
   CustomerID → sender.customerId, source → pos_customer.
2. DOM đã quan sát: label[name="search-customer-input"].customer-search có tên khách đã chọn
   trong .text-weight-bold. Input search chứa text đang gõ không phải identity khách đã chọn.
   Label này không có CustomerID; không suy ID từ tên và không chọn khách gần nhất.
3. Xác định CustomerID của đúng khách đang chọn từ state/response POS có bằng chứng.
   Có thể quan sát request get-list-by-customerid do MISA phát ra khi chọn/mở khách để lấy ID,
   nhưng request cuối cùng bất kỳ KHÔNG phải bằng chứng đủ về khách active.
   Bind với sự kiện chọn khách/draft/tenant đã xác minh, chặn response cũ sau đổi khách/giỏ.
   Nếu chưa xác minh được identity, cho nhập tay và báo đúng giới hạn; không điền nhầm khách.
4. Dùng cache có key company+branch+customerId, request correlation rõ ràng, giới hạn thời gian;
   không dùng cache global theo tên hoặc tên CTV đã làm sạch.
   Không cần click tự động tên khách nếu đã có identity/API đọc; không làm gián đoạn POS.
5. Validate HTTP/Success/Code/Data.CustomerID và tenant trước khi sử dụng.
   Thiếu trường nào để trống và báo bổ sung; không dùng lỗi/hết phiên làm dữ liệu khách rỗng thành công.
6. Khi đổi nguồn người gửi, thay CẢ tên/tel/address/customerId; trường thiếu phải xóa giá trị cũ.
   Nếu form đã có dữ liệu thì xác nhận thay thế kể cả currentConfig còn null (popup mới chưa lưu).
   Không giữ SĐT/địa chỉ của A sau khi chọn B. Không sửa người nhận.
7. Hiện loading, chống click lặp/race. Sau khi popup đóng hoặc người dùng chọn nguồn khác,
   response cũ không được ghi đè dữ liệu mới. Lỗi có retry và vẫn nhập tay được.
   Chọn nguồn/đọc API chưa phải lưu cấu hình; chỉ “Lưu giao SG” mới áp dụng cho draft.
8. Nếu mở rộng MAIN/isolated bridge: chỉ gửi customerId/name/tel/address và context tối thiểu,
   không chuyển raw response chứa công nợ/70 dòng receipt, không headers/token/cookie.
   Escape dữ liệu, không ghi thông tin khách thật vào fixtures/log/docs.
9. Đồng thời xử lý các lỗi recovery trong docs/giao-sg-review.md:
   giữ shippingConfig/generationId ở mọi pending, đặc biệt MISA_SUCCEEDED_AWAITING_DETAIL;
   nút retry phải lấy snapshot theo intentId từ repository và truyền vào create record,
   kiểm tra tenant/RefID; reload/recovery không làm mất người gửi/người nhận/COD/allowPartialDelivery.

TEST VÀ BÀN GIAO
- Fixture giả cho đủ 4 trường và trường hợp chỉ có CustomerID/Address rỗng như TEST.
- Popup thật/mô phỏng DOM gọi implementation: chọn CTV đầy đủ, thiếu SĐT/địa chỉ, dữ liệu cũ
  phải bị xóa, bắt nhập bổ sung; xác nhận thay thế khi popup mới chưa lưu; người nhận không đổi.
- Đổi A→B response A về sau; chuyển giỏ; đóng popup; đổi sang nhập tay/mẫu shop;
  response cũ không được ghi đè. Thiếu identity thì không tự điền nhầm.
- Lỗi mạng/hết phiên không làm hỏng cấu hình đã lưu. Recovery sau lỗi detail/DB/network giữ snapshot.
- Chạy các test Giao SG/hủy/auto capture/quản lý phù hợp. Phân biệt mock pass và quan sát MISA thật.
- Báo file thay đổi, tests, nguồn xác định CustomerID và giới hạn còn thiếu.
Triển khai phần đã đủ thông tin, không chỉ trả lời kế hoạch. Không yêu cầu token mới để phát triển.
```
