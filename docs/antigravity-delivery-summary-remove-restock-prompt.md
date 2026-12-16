# Prompt: Tổng đơn giao, bỏ bước nhập kho, tên sản phẩm trước SKU

```text
Sửa extension tại D:\FPT\project\support_cobodenim\toolCalcCTV.
Đọc AGENTS.md nếu có, git status/diff, implementation-notes và code thật trước khi sửa.
Không ghi đè thay đổi người dùng, không tự commit/push, không ghi giao dịch MISA để test.

YÊU CẦU MỚI ƯU TIÊN
1. Bỏ tab Chờ nhập kho, thay vị trí bằng tab “Tổng đơn giao”.
2. Tổng đơn giao có bảng 3 cột: Ngày giao | Tổng số đơn | Tổng tiền.
3. Shop tự nhập kho bằng tay trên MISA; extension chỉ cần xác nhận nhận hàng ở Chờ trả hàng.
   Không bắt xác nhận nhập kho, không giữ đơn chưa hoàn tất chỉ vì thiếu restockedQty.
4. Ở các bảng sản phẩm: TÊN SẢN PHẨM in đậm dòng trên, SKU nhỏ/màu phụ dòng dưới.

A. BỎ BƯỚC NHẬP KHO TRONG WORKFLOW
- Bỏ tab/count/badge Chờ nhập kho, các nút Xác nhận đã nhập kho MISA và input Nhập kho thêm,
  các cột Đã kho/Nhập kho thêm trên bảng thao tác; bỏ lời nhắc nhập kho bắt buộc.
- Tại Chờ trả hàng có nút “Xác nhận đã nhận hàng”; giữ nhập số lượng thực nhận theo dòng,
  mặc định 0, không tự nhận hết khi chỉ mở màn hình.
- Nhận thiếu/nhận nhiều lần vẫn được: còn thiếu thì giữ Chờ trả, nhận đủ thì hết nghĩa vụ hàng hoàn.
- Đơn hoàn tất khi đã có kết quả đủ và nhận đủ phần cần trả, không còn lỗi nghiệp vụ khác;
  không yêu cầu restockedQty==receivedQty. Đơn khách nhận hết vẫn hoàn tất như hiện có.
- Không tự đặt restockedQty=receivedQty để giả đã nhập kho; thay quy tắc hoàn tất.
- Không gọi API nhập kho/hoàn tiền/sửa hóa đơn. Xác nhận chỉ ghi nhận shop đã nhận hàng thực tế.
- Giữ trường/restock events lịch sử và đọc backup cũ, nhưng không để chúng khóa workflow mới.
  Đơn cũ đã nhận đủ nhưng đang Chờ nhập kho sẽ tự thuộc Hoàn tất theo policy mới,
  không bắt nhân viên mở từng đơn xác nhận. Không ghi received giả cho đơn chưa thực nhận.
- Tách hoàn tất giao hàng với cancelled terminal: đơn hủy chỉ Đã hủy/Tất cả, không Hoàn tất giao.
- Chỉnh derived summary/filter/count/service/UI, không chỉ ẩn tab và để pendingRestock chặn completion.
- Nếu service cũ có route nhập kho, ngăn UI mới gọi; giữ khả năng đọc dữ liệu lịch sử thay vì xóa DB.

B. TAB TỔNG ĐƠN GIAO
- Đây là view tổng hợp mới, KHÔNG chỉ đổi nhãn tab chờ nhập kho trên filter cũ.
- Bảng chỉ ba cột Ngày giao | Tổng số đơn | Tổng tiền, mỗi ngày một dòng, mới nhất trước.
- “Ngày giao” = ngày đã bàn giao shipper thực tế theo handedOverAt/batch confirmed,
  không phải ngày tạo hóa đơn, không phải ngày nhận hàng hoàn. Nhóm lịch Asia/Ho_Chi_Minh.
- “Tổng số đơn” = số record/hóa đơn duy nhất đã bàn giao trong ngày đó; không đếm số món,
  số event hoặc số lần refresh. Nhiều batch cùng ngày cộng chung, record không nhân đôi.
- Đợt bàn giao bổ sung của cùng đơn không tính thêm một đơn mới; quy ước ngày tính theo
  lần bàn giao đầu tiên còn hiệu lực. Hoàn tác bàn giao invalid không được tính là đã giao.
- “Tổng tiền” = tổng COD đã khai báo tại thời điểm bàn giao, dùng snapshot batch nếu có.
  Chú thích ngắn “Theo ngày bàn giao · Tổng COD”, không gọi đây là tiền đã thực thu/doanh thu.
- Dùng giá trị số chuẩn, 0 là hợp lệ. Nếu record cũ thiếu COD/snapshot, hiển thị tổng đã biết
  và thông báo số đơn thiếu tiền, không âm thầm lấy TotalAmount MISA giả thành COD hoặc bịa 0.
  Nếu chỉ có COD hiện tại, nguồn fallback phải rõ; không tự khẳng định đó là giá trị lúc bàn giao.
- Theo policy hủy hiện tại, đơn đã xác nhận hủy loại khỏi tổng số/tổng tiền view này;
  ghi chú ngắn “Không gồm đơn đã hủy”. Dữ liệu batch/hủy gốc vẫn giữ nguyên để tra cứu lịch sử.
- Chờ bàn giao không tính, completed đã giao vẫn tính, return một phần không tự chỉnh COD lịch sử.
- Tái dùng ngày Từ/Đến nhưng lọc theo ngày bàn giao khi đang xem Tổng đơn giao; nhãn thể hiện rõ.
  Không tái dùng bộ lọc ngày hóa đơn khiến view trả sai ngày. Nếu giữ search, lọc record trước tổng
  và chỉ rõ phạm vi, hoặc ẩn search không phù hợp view summary.
- Footer có tổng đơn và tổng COD trong khoảng hiển thị. Empty state colspan=3.
- Ẩn chọn đơn/Bàn giao shipper/nhận hàng hàng loạt trên view summary, không render bảng 7 cột.
- View chỉ lấy dữ liệu local đã có, giữ chú thích dữ liệu trên máy này; không quảng bá đủ mọi đơn MISA.
- Migration record legacy thiếu handover evidence không tự suy ngày từ createdAt; hiện số đơn thiếu
  ngày bàn giao riêng nếu cần, không đưa nhầm vào một ngày.

C. TÊN SẢN PHẨM TRÊN, SKU DƯỚI
- Ví dụ:
  **SƠ MI TM DÀI TAY SLIM (TRẮNG/XS)**
  SMTDTS01-TR-XS
- Dùng itemName/InventoryItemName đúng dữ liệu, SKU giữ nguyên size/màu, không normalize bỏ size.
- Áp dụng nhất quán bảng đối soát chi tiết, hóa đơn MISA hiện tại, popup nhận hàng nhiều đơn
  và các bảng sản phẩm liên quan. Không đổi ý nghĩa bảng danh sách hóa đơn/CTV.
- Nếu thiếu tên dùng SKU làm fallback đậm, không lặp SKU thành hai dòng giống nhau.
- Escape dữ liệu/textContent; tên dài xuống dòng, SKU vẫn đọc/copy được.

D. TƯƠNG THÍCH / VERSION / TEST
- Schema/backup cũ vẫn đọc, restock history không bị xóa. Không reset hàng gửi/khách nhận/đã về/batch.
- Header/menu badge/count cập nhật sau nhận đủ, hủy, bàn giao/hoàn tác; không còn số Chờ nhập kho.
- Tăng patch manifest.version từ version thực tế một lần cho đợt này, hiển thị version động,
  cập nhật CHANGELOG/README/implementation-notes. Không hardcode 1.0.2 từ ảnh.
- Tests: nhận 1/2 giữ chờ, nhận nốt đủ hoàn tất không cần nhập kho; record cũ nhận đủ restocked0
  tự hoàn tất; chưa nhận không bị hoàn tất giả; cancelled không chảy vào completed.
- Tổng hợp 2 batch cùng ngày, 2 ngày khác nhau, record trùng event, retry, hoàn tác, bàn giao bổ sung,
  hủy trước/sau bàn giao, COD0, thiếu COD/ngày, qua nửa đêm +07, lọc khoảng ngày.
- Nhận hoàn không đổi tổng COD đã bàn giao; tiền không được coi là thực thu. Snapshot không có
  phải có fallback rõ. Empty state/summary view không có CTA chọn bàn giao.
- Kiểm tra tên đậm/SKU phụ ở mọi view sản phẩm, thiếu tên và chuỗi HTML an toàn.
- Test gọi production domain/repository/UI handlers, sửa test cũ đòi nhập kho thành policy mới
  với assertion có ý nghĩa, không chỉ xóa assertions.
- Hồi quy bàn giao/hủy terminal/refresh read-only/recipient nullable/địa chỉ/tiền/backup.
- Không tạo giao dịch thật để test; phân biệt mock pass với POS thật.

BÀN GIAO
Triển khai code/demo/tests/docs. Báo files, tests và version cũ→mới; hướng dẫn Reload extension
rồi F5 POS. Nếu có giới hạn dữ liệu lịch sử phải nói rõ, không giả toàn bộ báo cáo đã đầy đủ.
Không chỉ trả lời kế hoạch.
```
