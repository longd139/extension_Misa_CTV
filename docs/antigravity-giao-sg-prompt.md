# Prompt nâng cấp: Giao SG

Ngày 14/12/2026. Đặc tả này thay thế UI toggle “Giao 1 phần” cũ; giữ dữ liệu và nghiệp vụ theo dõi hàng đã có.
Copy khối dưới vào Antigravity. Nếu người dùng bổ sung câu trả lời về người gửi/COD, ưu tiên câu trả lời đó.

```text
Triển khai nâng cấp extension tại D:\FPT\project\support_cobodenim\toolCalcCTV.
Đọc AGENTS.md nếu có, git status/diff, implementation notes và code thực tế trước khi sửa.
Không ghi đè file người dùng, không commit/push/deploy tự động, không chạy request ghi MISA để test.

YÊU CẦU MỚI CỦA SHOP
1. Các lý do xác nhận hủy cho nhập từ 1 ký tự, ví dụ “.”; không ép 3 ký tự.
2. Hóa đơn đã hủy phải làm giảm số trên menu; nếu số còn 0 thì ẩn huy hiệu.
3. Thay checkbox “Giao 1 phần” ở sidebar thanh toán bằng BUTTON nhãn chính xác “Giao SG”.
4. Click Giao SG mở popup thông tin giao nội thành:
   - thông tin người gửi, có lựa chọn lấy từ CTV/khách hàng đang chọn trên POS;
   - thông tin người nhận;
   - phí ship, COD và cách thu phí;
   - “Có giao 1 phần không?”.
5. Tiếp tục bấm Thu tiền/F9 theo luồng MISA. Lưu thông tin giao theo đúng hóa đơn thành công.
6. Shop đã trả lời rõ: CTV là NGƯỜI GỬI, NGƯỜI NHẬN nhập riêng. Không tự điền khách POS
   vào người nhận, không cần nút lấy khách POS cho người nhận trong bản này.
7. Shop đã chốt cách thu phí linh hoạt: cho chọn Cộng phí ship vào COD hoặc Thu phí ship riêng.
Shipper chỉ có 1 người, không thêm trường chọn shipper hay app shipper.

A. LÝ DO TỐI THIỂU 1 KÝ TỰ
- Sau trim: có ít nhất 1 ký tự được chấp nhận, rỗng/toàn khoảng trắng bị từ chối.
- Áp dụng nhất quán domain/UI cho xác nhận hủy và xác nhận hàng đang ở đâu để bước sau không
  tiếp tục báo lỗi 3 ký tự. Dùng chung helper cho các lý do bắt buộc (kể cả sửa sai nếu dùng helper đó).
- Cập nhật thông báo, placeholder, validation, tests và docs. Không chỉ sửa toast.
- Lưu lịch sử, người thao tác, thời gian như cũ.

B. BADGE MENU
- Đổi entry quản lý thành “Giao SG” cho nhất quán với nút mở form. Giữ lối truy cập và dữ liệu cũ.
- Badge chính biểu thị số hồ sơ Giao SG còn xử lý, KHÔNG bao gồm hóa đơn đã xác nhận hủy,
  hồ sơ hoàn tất hoặc đã đóng/lưu trữ. Chưa xác nhận hủy thì chưa tự loại như hủy thành công.
- Đếm theo hồ sơ duy nhất, không cộng các nhóm lọc giao nhau; nếu 0 ẩn badge khỏi menu.
- Refresh ngay sau commit hủy/đóng/hoàn tất/manual recovery/import và khi tab khác cập nhật,
  có cơ chế kiểm tra lại khi mở menu; không cần F5 mới giảm số.
- KHÔNG đổi isCompleted hoặc giả hàng đã về để đạt mục tiêu giảm badge.
- Đơn hủy vẫn nằm ở Tất cả/Đã hủy. Nếu còn hàng cần thu hồi/nhập kho/chưa rõ hàng ở đâu,
  giữ hàng và cảnh báo riêng trong màn hình quản lý (ví dụ “Đơn hủy còn hàng cần đối soát”).
  Badge chính đã loại đơn hủy không được làm nghĩa vụ hàng biến mất.
- Code hiện dùng computeFilterCounts().incompleteTotal cho badge nên đơn hủy chưa xác định
  custody còn bị tính. Thêm count chuyên cho menu thay vì đổi mọi thống kê hoàn tất.

C. BUTTON VÀ POPUP GIAO SG
- Bỏ toggle ngoài sidebar, thay button Giao SG + lối mở Quản lý, không che F4/F9/F10.
- Bấm button chỉ mở form, không tự gửi đơn và không tự bấm Thu tiền.
- Mở khi giỏ chưa có hàng vẫn có thể nhập nháp nếu cần, nhưng không tạo hồ sơ hóa đơn rỗng.
- Popup chia nhóm đơn giản bằng tiếng Việt:

  Người gửi
    Nguồn: [CTV/khách đang chọn trên POS] [Thông tin shop đã lưu] [Nhập tay]
    Tên, Số điện thoại, Địa chỉ (có thể sửa sau khi lấy dữ liệu).
  Người nhận
    Tên, Số điện thoại, Địa chỉ giao chi tiết, Ghi chú giao hàng.
    Nhập riêng thông tin người nhận; KHÔNG lấy CTV từ POS làm người nhận.
  Phí và thu hộ
    Phí ship (VND).
    Tiền hàng cần thu hộ (VND; giá trị gợi ý phải thể hiện nguồn, cho sửa).
    Ai chịu phí ship: Khách nhận / Người gửi-shop.
    Cách thu phí khách: Cộng vào COD / Thu phí ship riêng (nếu khách chịu phí).
    Tổng COD cần thu hiển thị rõ, không cộng phí hai lần.
  Giao hàng
    Có giao 1 phần không? [Có / Không], lựa chọn rõ ràng; không tự mặc định Có.
    [Đóng] [Lưu giao SG].

- Đây là lựa chọn linh hoạt về nguồn địa chỉ và cách thu phí; ưu tiên câu trả lời mới của shop
  nếu có, không hardcode mọi COD bao gồm ship hay tự mặc định toàn bộ hóa đơn là chưa trả.
- Khi lưu, kiểm tra người gửi/người nhận có tên, số điện thoại và địa chỉ cần thiết; không ép
  regex quá chặt theo một nhà mạng, hiển thị trường thiếu và cho sửa trực tiếp.
- Đóng popup chưa lưu không áp thay đổi. Mở lại sau lưu phải hiện đúng dữ liệu đã lưu của draft đó.
- Sau lưu, button có trạng thái “Giao SG • Đã lưu” hoặc summary ngắn + Sửa/Xóa cấu hình cho giỏ;
  vẫn giữ chữ Giao SG. Chỉ khi lưu hợp lệ mới bật intent theo dõi của draft.
- Đổi khách trên POS sau khi lưu không âm thầm thay người gửi/người nhận đã chọn. Cho nút
  lấy lại thông tin với xác nhận thay thế dữ liệu người dùng đã sửa.

D. NGUỒN DỮ LIỆU CTV/KHÁCH
- Dùng khách đang được chọn thực sự ở vùng thông tin khách POS làm nguồn, không lấy text đang gõ.
- Đọc customerId/name/tel/address từ dữ liệu đã có hoặc API đọc đã xác minh nếu có đủ schema.
  Code hiện extractCurrentCustomerFromDOM chủ yếu lấy tên; không được tự khẳng định đã có địa chỉ/SĐT.
- Thiếu trường nào để trống cho nhập tay, thông báo ngắn “Chưa lấy được địa chỉ từ MISA”.
  Không đoán endpoint, không lấy nhầm khách từ cache, không chép auth headers vào storage.
- Cho lưu thông tin shop làm mẫu người gửi trên máy; không tự ghi dữ liệu này ngược vào khách MISA.

E. PHÍ SHIP / COD
- Tất cả số tiền là VND nguyên, hữu hạn, không âm; chấp nhận 0. Dùng parser/format tách biệt
  với giá trị chuẩn để không hiểu 30.000 thành 30; có nhãn rõ cho từng ô.
- Tiền hàng thu hộ chỉ là tiền shipper cần thu, không mặc định bằng tổng hóa đơn khi MISA đã thu
  một phần/toàn bộ hoặc ghi nợ. Nếu không xác minh nguồn thì yêu cầu nhập, không giả 0 hoặc tổng tiền.
- totalCod = goodsCod + shippingFee chỉ khi khách chịu phí và chọn cộng ship vào COD;
  các trường hợp khác totalCod = goodsCod. Nếu thu ship riêng thì hiển thị ship riêng bên cạnh COD.
- Nếu khách đã trả tiền hàng: goodsCod có thể bằng 0. Người gửi/shop trả ship thì không cộng vào COD.
- Form này chỉ ghi thông tin giao/thu hộ, KHÔNG thay phương thức thanh toán, tiền phải thu,
  thuế, giá, công nợ, phí ship hoặc tồn kho trên MISA.
- Khách nhận một phần: không tự suy giá từng món bằng giá CTV hoặc tỷ lệ tổng đơn. Giữ số COD
  đã khai báo; khi cập nhật giao hàng có thể ghi số tiền thực thu riêng để đối soát, có lịch sử.
  Chỉ làm ghi nhận số thực thu đơn giản nếu cần, không mở rộng thành kế toán COD hoàn chỉnh.

F. LƯU ĐÚNG ĐƠN VÀ THEO DÕI GIAO ĐỦ/GIAO MỘT PHẦN
- Giữ module partial-delivery nếu phù hợp, không rename đại trà gây mất DB/backup cũ.
- Thêm shipping config/version: sender, recipient, nguồn dữ liệu/customerId nếu có,
  shippingFee, goodsCod, payer, collectionMode, totalCod, allowPartialDelivery, deliveryNote.
  Snapshot bất biến gắn đúng intent/RefID lúc gửi, không đọc form/giỏ hiện tại khi response về.
- Lưu cấu hình riêng theo draft/tab có identity ổn định, tenant/branch; có recovery sau reload.
  KHÔNG dùng một cờ global hoặc fallback default để tự gắn request bất kỳ.
- Các lỗi correlation/mất mạng/recovery trong docs/giao-1-phan-auto-capture-review.md phải được
  tính đến khi thay toggle; nếu chưa xác định được draft → RefID, không quảng bá tự lưu chắc chắn.
  Không lấy active draft lúc postMessage tới làm bằng chứng về giỏ đã gửi request.
- MISA thanh toán lỗi: giữ cấu hình cho thử lại, không tạo hồ sơ chính thức.
- MISA thành công nhưng local/detail lỗi: giữ intent chứa cấu hình giao, retry không thanh toán lại.
- Commit thành công: tạo đúng một hồ sơ Giao SG; đơn mới không thừa kế địa chỉ/COD/allowPartial
  của đơn trước. Mẫu thông tin shop là ngoại lệ có chủ đích, không phải cấu hình đơn.
- allowPartialDelivery=false vẫn là đơn Giao SG cần theo dõi. Không dùng cờ này để tắt capture.
  allowPartialDelivery và shippingEnabled phải là hai khái niệm riêng.
- Không cho giao một phần: UI ưu tiên Khách nhận toàn bộ / Hoàn toàn bộ, nhưng nếu thực tế xảy ra
  ngoại lệ một phần thì vẫn cho ghi nhận có lý do, không làm mất hàng hoặc chặn đối soát.
- Có giao một phần: giữ cập nhật từng SKU/màu/size và nhận hàng trả nhiều lần như hiện tại.
- Không cấu hình Giao SG: thanh toán POS bình thường không tự tạo hồ sơ giao SG.

G. TƯƠNG THÍCH VÀ BẢO VỆ DỮ LIỆU
- Record cũ thiếu shipping config vẫn xem/nhận trả/hủy được, hiện “Chưa có thông tin giao SG”,
  không ép nhập lại mới xử lý được. Không mặc định khách cũ/số COD từ một đơn khác.
- Nếu cần migration/backup schema, hỗ trợ bản cũ và roundtrip, giữ lịch sử và khóa record hiện có.
- Whitelist message, textContent/escape cho tên/địa chỉ/ghi chú; không log dữ liệu khách thô.
- Không thêm cloud/Zalo/API giao hàng hoặc tự gửi thông tin người nhận ra ngoài.
- Scope POS hiện có, UI responsive, không mount trùng hoặc tạo vòng lặp MutationObserver.

H. KIỂM THỬ VÀ BÀN GIAO
- Lý do “.”/“a” được chấp nhận; rỗng/toàn space bị từ chối ở UI và domain.
- Badge: 4 đơn active → hủy 1 còn 3; hủy hết ẩn badge; pending chưa xác nhận không giả hủy;
  cancelled còn hàng không tính badge chính nhưng vẫn hiện cảnh báo/thu hồi, reload đúng số.
- Form: nguồn CTV đúng khách, thiếu địa chỉ nhập tay, người gửi và người nhận không bị trộn,
  đóng chưa lưu, mở lại dữ liệu đã lưu, đổi khách không ghi đè địa chỉ đã sửa.
- Phí: goodsCod 500000, ship 30000, cộng COD = 530000; thu ship riêng = COD 500000 + ship riêng 30000;
  shop chịu ship = COD 500000; tiền hàng đã trả/ship shop trả = COD 0.
- Chọn Có/Không giao một phần đều capture đúng; không cấu hình không capture.
- Hai giỏ cùng hàng/khác địa chỉ, chuyển tab, response trễ, reload, duplicate request,
  mất mạng chưa rõ kết quả, lưu lỗi rồi recovery: không mất/nhầm cấu hình, không nhân đôi hồ sơ.
- Record/backup cũ vẫn xử lý, chức năng hủy tự động vẫn hoạt động, hồi quy CTV/F4/F9/F10/nhận hàng.
- Test gọi implementation thật, không copy công thức. Ghi rõ mock pass và quan sát POS thật.
- Cập nhật demo, test, README và implementation-notes ngắn theo chặng để tiếp tục phiên sau.
- Bàn giao file thay đổi, test/kết quả, phần API đọc khách/draft identity chưa xác minh và hướng dẫn
  reload extension. Không tự tạo đơn MISA thật chỉ để nghiệm thu.
Triển khai trong repo hiện có, không chỉ trả lời kế hoạch.
```
