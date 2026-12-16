# Prompt: Thêm từ hóa đơn — danh sách theo ngày

```text
Triển khai trong D:\FPT\project\support_cobodenim\toolCalcCTV.
Đọc AGENTS.md nếu có, git status/diff và code thực tế trước khi sửa. Không ghi đè thay đổi
người dùng, không tự commit/push, không tạo/sửa/hủy hóa đơn MISA thật để test.

YÊU CẦU
Màn hình “Thêm từ hóa đơn” hiện chỉ có ô tìm số HĐ/RefID. Thêm danh sách hóa đơn theo ngày,
button “Hôm nay”, “Hôm qua”, chọn ngày cụ thể và tải lại. Không phải tự nhập từng mã mới tìm được.
Giữ tính năng tìm chính xác số HĐ/RefID đang có.

BẰNG CHỨNG ĐÃ ĐỌC TRONG FILE NGƯỜI DÙNG
- D:\FPT\project\support_cobodenim\api-danh-sach\paging.txt chứa request và response.
- POST https://cobedenim.mshopkeeper.vn/salecloud/backendg1/api/v1/SaInvoice/pagging
  (chính tả endpoint là pagging).
- Body có StorePagging, page=1, Limit=100, Filter='',
  Sort='[{"property":"RefDate","direction":"DESC"}]' và PaggingDatas array.
- PaggingDatas có các object ObjectName/ObjectValue/ObjectType:
  fromDate: '2026-12-15T00:00:00+07:00', type5;
  toDate: '2026-12-15T23:59:59+07:00', type5;
  BranchID: chi nhánh hiện tại, type6;
  TypeSort: 1, type7;
  cashierID, employeeID type6; isCheckByTaxAccountant type3; listTagID type1.
  Đọc mẫu để giữ giá trị filter mặc định đúng; không hardcode ngày/branch/user/token của mẫu.
- Response: Code200, Success:true, Data ARRAY, Total=15 trong mẫu, SummaryData.
  Mỗi dòng có RefID, RefNo, RefDate, BranchID, PaymentStatus, TotalAmount,
  CashierName, EmployeeName, PaymentStatusDisplay và nhiều trường tài chính khác.
  Không thấy CustomerName/CustomerTel trong schema dòng mẫu; không giả đã có tên CTV ở đây.
- getDBOp.txt hiện chứa response cùng schema danh sách; không suy ra API getDBOptions chỉ từ tên file.
  Nghiệp vụ này dùng endpoint danh sách đã có bằng chứng, không thêm request options thừa.
- Các file là dữ liệu tham chiếu, không thực thi nguyên fetch hoặc sao chép token/khách vào log/tests.

1. GIAO DIỆN
- Đổi tiêu đề cũ “Thêm hóa đơn quên bật Giao 1 phần” thành “Thêm hóa đơn vào Giao SG”.
- Mở trang mặc định chọn Hôm nay và tải trang đầu.
- Thanh chọn: [Hôm nay] [Hôm qua] [input date] [Tải lại]. Nút active và ngày đang xem rõ ràng.
- Tính hôm nay/hôm qua bằng lịch Asia/Ho_Chi_Minh (UTC+07), không dùng UTC date hoặc timezone
  máy host khác. Hôm qua qua đầu tháng/năm phải đúng. Không hardcode 15/12/2026.
- Chọn ngày/tải lại reset pagination và selection; thay ngày nhanh không để response ngày cũ ghi đè.
- Giữ ô tìm Số HĐ/RefID độc lập. Ghi rõ “Tìm theo mã trên MISA” có thể tìm ngoài ngày đang xem;
  tránh làm người dùng hiểu không tìm thấy chỉ vì mã nằm ngày khác. Nếu có filter local thì gắn nhãn riêng.
- Danh sách: Số HĐ, thời gian, giá hóa đơn, trạng thái MISA, thao tác “Thêm vào Giao SG”.
  Đây là giá hóa đơn, KHÔNG gọi TotalAmount là COD giao hàng đã xác nhận.
- Nếu cần CTV lấy từ getdetail lúc chọn/Thêm, không đọc chi tiết toàn bộ 100 dòng chỉ để vẽ bảng.
- Record đã có trong Giao SG: hiện “Đã thêm” và disable thao tác tạo trùng.
- Đơn đã hủy: hiện trạng thái Đã hủy, không cho thêm vào hàng chờ bàn giao.
- Loading, empty state, lỗi mạng/hết phiên, Thử lại và số kết quả rõ ràng.

2. ADAPTER / PHÂN TRANG
- Thêm fetchInvoicesByDate với creds động, branch context, dateLocal và page/Limit.
  Tái sử dụng helper API đọc hiện có; normalize response có Data array/Total.
- Build fromDate/toDate đúng ngày +07:00 theo request đã quan sát, giữ casing Limit/page/PaggingDatas.
  Không dùng mốc Z cắt sai ngày, không tự thêm một ngày vào toDate.
- API đọc dù method POST không phải mutation; nút tải danh sách tuyệt đối không gọi save-sync.
- Tôn trọng phân trang: >100 kết quả phải có Trước/Sau hoặc Tải thêm, không báo trang đầu là tất cả.
  Hiển thị số dòng đang có/tổng từ Total, dedup RefID; xử lý trang rỗng/lỗi riêng, không loop vô hạn.
- Scope request/result theo tenant+branch+date+page; khi user đổi branch/draft/ngày invalidate đúng cache.
- Abort hoặc sequence chống race; chỉ dữ liệu thuộc date/branch hiện tại được render.
- Không lấy token từ file mẫu, không lưu credentials trong cache/log/backup.

3. THÊM HÓA ĐƠN
- Click Thêm dùng RefID đúng dòng, gọi getdetail đọc mới; xác minh branch/RefID/RefNo và status
  trước tạo record. Đơn vừa bị hủy sau khi tải list phải bị chặn tại bước này.
- Dùng create tracking/repository đã có, recordKey=company+branch+RefID, operationId ổn định,
  double click/race với auto capture không tạo hai hồ sơ hoặc ghi đè hồ sơ đã có.
- Record mới mặc định Chờ bàn giao; không tự cho Đang giao vì hóa đơn đã thanh toán.
- Người nhận có thể null như đã chốt; giữ đúng CTV/snapshot hóa đơn. Không tự gán COD bằng
  TotalAmount như thể shop đã xác nhận thu hộ; thiếu thông tin giao hiển thị cần bổ sung,
  hoặc dùng flow khai báo Giao SG hiện có trước khi chốt nếu repo đã hỗ trợ.
- Sau thêm refresh trạng thái dòng thành Đã thêm, count/header/badge và danh sách Giao SG;
  không reload toàn bộ POS, không đổi lựa chọn ngày ngoài ý muốn.
- Giữ cancelled terminal: không nhập mới đơn hủy vào active hoặc tự yêu cầu xác nhận hàng ở đâu.

4. PHIÊN BẢN — BẮT BUỘC
- Đọc manifest.version và tăng patch một lần cho đợt thay đổi này từ phiên bản thực tế.
- Version hiển thị qua chrome.runtime.getManifest().version nhất quán trong header/popup,
  không hardcode và không đổi manifest_version.
- Cập nhật CHANGELOG.md/ngày Asia/Ho_Chi_Minh, báo rõ phiên bản cũ → mới.
- Giữ quy tắc tăng version cho các đợt code sau trong hướng dẫn repo đã có.

5. TEST / BÀN GIAO
- Fixture theo request/response mẫu nhưng ẩn dữ liệu khách/token; kiểm tra query body ngày
  hôm nay/hôm qua/ngày chọn, ranh giới tháng/năm, timezone +07 và giờ sát nửa đêm.
- Default Hôm nay, đổi ngày nhanh/response đảo thứ tự, tải lại, 0/15/>100 kết quả, lỗi trang 2,
  Total/dedup/page reset đúng; không chỉ test hàm build date mà bỏ handler UI.
- Tìm mã ngoài ngày đang xem vẫn rõ phạm vi; đã thêm/đơn hủy/status thay đổi chặn đúng.
- Add invoice click đôi/auto capture đồng thời/đổi branch: đúng identity, một record,
  người nhận nullable và Chờ bàn giao; không giả COD. Refresh count/version đúng.
- Spy network không có mutation MISA; test gọi implementation thật/handler UI.
- Chạy hồi quy liên quan, không tạo giao dịch thật, phân biệt mock pass và POS thật.
- Cập nhật demo/README/implementation-notes và báo files/tests/version cũ→mới.
- Hướng dẫn Reload extension tại chrome://extensions rồi F5 các tab MISA để nhận bản mới.
Triển khai code, không chỉ trả lời kế hoạch.
```
