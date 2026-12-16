# Prompt bổ sung: đổi hàng sau giao, cập nhật sản phẩm từ MISA

```text
Tiếp tục sửa extension tại D:\FPT\project\support_cobodenim\toolCalcCTV.
Đọc AGENTS.md nếu có, git status/diff, implementation notes và luồng refresh hiện tại.
Không ghi đè công việc đang có, không tự commit/push, không chạy API ghi MISA để test.

TRƯỜNG HỢP THỰC TẾ
Shipper đã giao và thu tiền thành công; khách thử không vừa, đổi sang món khác.
Nhân viên/chủ shop tự đi đổi và tự sửa hóa đơn trực tiếp trên MISA. Record Giao SG có thể
vẫn đang trạng thái Đang giao hoặc đã hoàn tất. Shop muốn bấm “Cập nhật từ MISA” để lấy
đúng sản phẩm mới, không bị khóa vì đã bàn giao/đã thu tiền/đã có kết quả giao.

1. CHO REFRESH Ở MỌI TRẠNG THÁI
- Nút Cập nhật từ MISA luôn có trong Chi tiết: waiting, handed_over/Đang giao,
  đã có accepted/return, completed và cancelled (cancelled chỉ đọc, không hồi sinh).
- Không bắt hoàn tác bàn giao/mở lại ca/xóa kết quả/đóng ca trước mới được đọc dữ liệu.
- Không yêu cầu còn returnExpectedQty hoặc chưa thu tiền mới cho cập nhật.
- RefID là identity chính, tenant/branch/RefNo kiểm tra đúng; API getdetail chỉ đọc.
  Nếu thao tác đổi hàng tạo hóa đơn mới RefID khác, không tự nối theo tên khách hoặc mã gần nhất;
  hiển thị cần liên kết rõ, không tự lấy một hóa đơn khác. Scope lần này là cùng hóa đơn đã sửa.
- Mapping hỗ trợ thêm/xóa/thay dòng/đổi SKU, size/màu, số lượng từ getdetail mới, không chỉ so qty.
- Response còn hàng cũ không được dùng để giả đã cập nhật; loại cache stale cho hành động
  cập nhật chủ động, validate schema/footer object-array/status/identity và thời điểm response.

2. HIỂN THỊ RÕ SẢN PHẨM HIỆN TẠI
- Bấm một lần: loading → đọc snapshot mới → lưu local → tự refresh bảng.
- Mục “Sản phẩm hiện tại trên MISA” hoặc “Hóa đơn MISA hiện tại” phải hiển thị sản phẩm mới
  ngay, tên đậm/SKU phụ, số lượng/giá/giá HĐ mới, thời điểm cập nhật.
- Đặt mục này ở vị trí dễ thấy trong Chi tiết. Không chỉ lưu snapshot ngầm trong khi bảng chính
  vẫn toàn hàng cũ khiến người dùng tưởng cập nhật không chạy.
- Nếu giữ bảng hàng đã bàn giao riêng, đổi tiêu đề rõ “Hàng đã bàn giao shipper / Đối soát”;
  có thể thu gọn lịch sử, không trình bày hàng cũ như sản phẩm hiện tại của khách.
- Cho xem diff rõ: món cũ → món mới, số lượng thay đổi, các dòng thêm/bỏ. Không match theo
  index hoặc gộp SKU bỏ size. Dòng đổi sản phẩm có thể mang RefDetailID mới.
- Giá HĐ mới cập nhật từ MISA; COD đã khai báo, COD snapshot ca và tiền đã thu nếu có giữ nguồn
  riêng. Không tự thu thêm/hoàn tiền/đổi phí ship chỉ từ việc đọc hóa đơn mới.

3. LỊCH SỬ BÀN GIAO VÀ ĐỔI DO SHOP TỰ XỬ LÝ
- Giữ snapshot handover/ca, hàng gửi gốc, actor/time và kết quả giao/thu tiền đã ghi.
- Refresh không sửa lịch sử thành shipper đã giao sản phẩm mới, không tự tạo ca bàn giao bổ sung.
- Sản phẩm mới/removed line sau bàn giao chỉ là thay đổi hóa đơn, không mặc định thành “shipper
  còn thiếu hàng” hoặc “bắt buộc bàn giao shipper bổ sung”: trường hợp này shop tự đi đổi.
- Cho ghi nhận tùy chọn “Shop tự xử lý đổi hàng” kèm ghi chú/actor/time bằng một thao tác local
  nếu cần để phân loại chênh lệch, không bắt chọn nó trước mới được refresh đọc dữ liệu.
- Nếu ghi nhận shop tự đổi: các món mới thuộc xử lý đổi của shop, không phát sinh đơn đang giao
  hoặc blocker ca shipper mới. Tuyệt đối không tự tăng received/restocked/accepted như bằng chứng
  thực nhận hàng hoặc nhập kho; giữ event ghi nhận đúng ý nghĩa.
- Không tự đánh dấu shipper giao thành công chỉ vì người dùng refresh; nếu record còn chưa báo
  kết quả thì vẫn cho cập nhật kết quả thật bằng luồng hiện có. Thay đổi snapshot không được
  phá khóa ca mới hoặc buộc mở lại ca đã hoàn thành nếu shipper đã được xác nhận xong.
- Không thay returnExpected/received hiện có hoặc xóa nghĩa vụ hàng thực sự của shipper
  khi chưa có thao tác kết quả/điều chỉnh có chủ đích. Phân biệt lịch sử với nghĩa vụ còn mở.
- Reconcile dùng event cập nhật có chủ đích: chênh lệch đã nhận diện không bị coi là lỗi vĩnh viễn
  chặn mọi thao tác; vẫn cho thấy cảnh báo chênh chưa xử lý nếu có liên quan nghiệp vụ thật.
- Policy cancelled terminal giữ nguyên: refresh phát hiện hủy thì chuyển Đã hủy ngay,
  không hỏi hàng ở đâu, không đưa lại Đang giao.

4. RELIABILITY / TEST
- Snapshot mới+event+revision ghi nhất quán, lặp cùng dữ liệu không nhân event hàng hóa;
  nhiều tab/race không để response cũ ghi đè sản phẩm mới.
- Auth/network/schema/identity lỗi giữ dữ liệu cũ và cho Thử lại; không biến lỗi thành hủy.
- Không gọi save-sync/addpoint/nhập kho hay bất kỳ API ghi MISA nào.
- Test đơn đã handed_over: MISA đổi A size M sang B size L cùng RefID → bấm refresh thấy B,
  handover gốc A còn nguyên, không tự thêm ca/received/restock/COD.
- Test completed/ca đã đóng vẫn refresh được và không mở lại ca shipper.
- Đang giao chưa báo kết quả vẫn refresh được nhưng không tự giả đã giao xong.
- Dòng cũ bị xóa, dòng mới có RefDetailID khác, nhiều dòng cùng SKU và qty khác nhau đúng mapping.
- Ghi nhận shop tự đổi nếu triển khai không tạo blocker/bàn giao thêm cho shipper,
  vẫn giữ nghĩa vụ hoàn thực sự đã có, không xóa quantity/history.
- Cùng invoice bị hủy, API lỗi/branch sai, stale cache, concurrent refresh, reload/backup giữ đúng dữ liệu.
- Test gọi production adapter/repository và UI handler; phân biệt mock pass với quan sát POS thật.
- Giữ hồi quy receiver/COD, hủy terminal, bàn giao/đóng ca trước ca mới và báo cáo Tổng đơn giao.

VERSION / BÀN GIAO
- Theo AGENTS.md tăng patch từ version hiện tại một lần cho đợt code; không hardcode từ ảnh,
  không tăng thêm nếu chỉ gộp thay đổi vào cùng đợt chưa bàn giao.
- Update CHANGELOG/README/notes, báo version cũ→mới, files và kết quả test.
- Reload extension rồi F5 POS; sau đó người dùng sửa MISA và bấm Cập nhật từ MISA để tải lại.
Triển khai không chỉ trả lời kế hoạch; không chạy giao dịch thật để test.
```
