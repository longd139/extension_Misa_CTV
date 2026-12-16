# Prompt: bàn giao theo đợt và thông tin hàng dự kiến hoàn

```text
Tiếp tục sửa extension tại D:\FPT\project\support_cobodenim\toolCalcCTV.
Đọc AGENTS.md nếu có, git status/diff, implementation-notes và code thực tế trước khi sửa.
Không ghi đè thay đổi người dùng, không tự commit/push/deploy, không tạo giao dịch MISA thật để test.

NHU CẦU SHOP
Chỉ có một shipper. Shipper lấy một đợt rồi đi giao, shop tiếp tục có đơn mới; các đơn mới
có thể được lấy vào hôm sau. Phải tách đơn chưa bàn giao và đơn shipper đã thực sự lấy.
Ngoài ra ở phần checkbox Giao 1 phần trong form, thêm 2 ô tùy chọn:
“Số lượng hàng dự kiến hoàn về” và “Tên món hàng dự kiến hoàn về”. Cả hai cho phép null độc lập.

1. TRẠNG THÁI BÀN GIAO ĐỘC LẬP
- Tạo hồ sơ Giao SG sau thanh toán MISA thành công KHÔNG có nghĩa đã giao shipper.
- Hồ sơ mới mặc định handoverStatus='waiting', hiện “Chờ bàn giao”.
- Chỉ khi nhân viên xác nhận shipper thực sự nhận hàng mới chuyển handoverStatus='handed_over',
  hiện “Đã bàn giao / Đang giao”, lưu handedOverAt, actor và handoverBatchId.
- Tách khỏi misaStatus và kết quả nhận/trả/nhập kho. Không dùng thời gian tạo hóa đơn làm giờ bàn giao.
- Không chuyển theo ngày/giờ tự động: đơn tạo trước/sau nửa đêm vẫn chờ đến khi được xác nhận lấy.
- Nếu cần diễn đạt đơn hôm sau: chỉ hiển thị ngày tạo/đã chờ bao lâu, chưa cần lịch lấy cứng.
- Giữ một shipper, không thêm select shipper.

2. BÀN GIAO THEO ĐỢT
- Thêm bộ lọc “Chờ bàn giao (N đơn)” và “Đang giao (N đơn)” trong màn hình Giao SG;
  vẫn giữ Đang xử lý tổng, Chờ trả/Chờ nhập kho/Đã hủy/Hoàn tất/Tất cả.
- Thêm button “Bàn giao shipper”, cho chọn nhiều đơn chờ bàn giao bằng checkbox ở dòng
  hoặc trong popup riêng. Nếu checkbox chọn dòng làm thêm cột, có thể đặt trong ô Thao tác
  hoặc popup để giữ bảng 7 cột đã chốt.
- Chọn tất cả chỉ áp dụng danh sách đang hiển thị/đã lọc và ghi rõ phạm vi; không chọn ngầm đơn ẩn.
- Trước lưu hiện danh sách số HĐ, số đơn, tổng số món và tổng COD đã biết. Đơn thiếu COD
  phải đánh dấu thiếu, không giả 0. Có nút “Xác nhận shipper đã nhận”.
- Tạo batch identity ổn định + thời điểm thật + người giao + snapshot những recordKey được chọn.
  Ngày giờ hiển thị Asia/Ho_Chi_Minh, dữ liệu thời gian lưu ISO nhất quán.
- Đơn mới xuất hiện sau khi đã mở xác nhận hoặc sau khi bàn giao không được tự chèn vào batch.
- Ví dụ 3 đơn được chọn bàn giao lúc 15h; 2 đơn phát sinh 17h → 3 Đang giao, 2 Chờ bàn giao.
  Hôm sau chọn 2 đơn đó tạo đợt mới, không sửa batch hôm trước.
- Lưu DB atomic batch+records+events+operationId nếu khả thi. Nếu thiết kế có partial success
  phải hiện rõ từng đơn thành công/thất bại và retry chỉ phần lỗi, không bàn giao hai lần.
- Revalidate trước commit: đúng tenant, revision, chưa bàn giao, chưa hoàn tất/đóng/hủy và không
  có cancel pending chưa xác minh. Đơn vừa hủy ở tab khác không lọt vào batch.
- Click lặp/reload/retry không tạo batch/event trùng. Không thêm lại record mới chỉ để ghi bàn giao.
- Trong Chi tiết có lịch sử đợt/ngày giờ bàn giao. Có thể lọc theo batch/ngày bàn giao.

3. ĐẾM VÀ TRẠNG THÁI HÀNG
- Badge menu chính vẫn là tổng đơn đang xử lý chưa hủy/hoàn tất/đóng, gồm cả chờ bàn giao
  và đã bàn giao. Bàn giao không làm biến mất đơn hoặc tăng đếm gấp đôi.
- “Đang giao” chỉ áp dụng đơn handed_over chưa hoàn tất và còn kết quả giao chưa giải quyết;
  đã giao xong khách nhưng còn chờ hàng trả thì xuất hiện nhóm chờ trả phù hợp, không giả đang đi giao mãi.
- Trạng thái giao một phần và nghĩa vụ hàng trả vẫn hoạt động như hiện tại.
- Hủy trước bàn giao: không tạo nghĩa vụ thu hồi từ shipper, nhưng không tự nhập kho MISA.
- Hủy sau bàn giao: giữ nghĩa vụ thu hồi/đối soát. Không reset số hàng và không tự xác nhận đã nhận hoàn.
- Code hiện có goodsCustody.DISPATCHED trong confirmGoodsCustody làm tăng returnExpectedQty
  cho phần unresolved. TUYỆT ĐỐI KHÔNG gọi nguyên thao tác này để bàn giao đơn active:
  bàn giao bình thường không có nghĩa toàn bộ hàng phải hoàn. Tách nghiệp vụ handover mới.
- Nếu kết quả giao/nhận hàng về tới nhưng record chưa có handover, cho xử lý ngoại lệ có lý do
  và dấu vết; không âm thầm giả giờ bàn giao. Không làm nhân viên mất cách ghi thực tế.
- Cho sửa nhầm bàn giao có lý do từ 1 ký tự, ghi event/actor/time; chỉ hoàn tác khi chưa có dữ liệu
  giao/hoàn/nhập kho phụ thuộc. Nếu đã có, hướng dẫn xử lý điều chỉnh, không xóa lịch sử batch.

4. HAI Ô THÔNG TIN HOÀN TRONG FORM
- Ngay dưới checkbox Giao 1 phần thêm:
  “Số lượng hàng dự kiến hoàn về” (không bắt buộc)
  “Tên món hàng dự kiến hoàn về” (không bắt buộc, text tự do)
- Khi tick thì hiện hai ô. Nếu bỏ tick sau khi đã gõ, không lưu hai giá trị ẩn ngầm; clear buffer
  hoặc hỏi giữ thông tin có chủ đích. Mở mới luôn trống như cơ chế clear hiện có.
- Hai trường null ĐỘC LẬP: cả hai trống, chỉ số, chỉ tên đều lưu được.
- Số lượng là input nhập số nguyên không âm; trống chuẩn hóa null, 0 giữ 0, không ép tên món
  phải có theo. Âm/lẻ/NaN/overflow báo lỗi rõ; tên trim rỗng thành null, không render 'null'.
- Đề xuất shippingConfig.expectedReturnQty: number|null và expectedReturnItemText: string|null;
  có thể đổi tên theo code nhưng phải phân biệt rõ với returnExpectedQty trên dòng SKU thực tế.
- Hai ô là ghi chú DỰ KIẾN khi tạo giao hàng, không tự tạo kết quả từ chối, không tăng
  returnExpectedQty/receivedQty/restockedQty, không tự suy SKU từ text, không chỉnh COD.
- Nếu khách thực tế trả khác dự kiến: nhân viên vẫn cập nhật kết quả từng món theo luồng hiện có;
  snapshot dự kiến được giữ để đối chiếu, không dùng làm bằng chứng shop đã nhận hàng.
- Trong Chi tiết hiển thị “Dự kiến hoàn: ...” nếu có giá trị; cho sửa ghi chú có audit khi cần,
  không bắt sửa cấu hình giao một phần mới nhận được hàng hoàn thực tế.
- Ban đầu không tick nhưng phát sinh giao một phần vẫn xử lý ngoại lệ như yêu cầu trước.

5. TƯƠNG THÍCH VÀ RECOVERY
- Record cũ không có handoverStatus: dùng trạng thái “Chưa xác định bàn giao”;
  có thể suy handed_over khi có sự kiện bàn giao xác thực mới, KHÔNG dùng ngày tạo để đoán.
  Nếu có kết quả giao/nhận hoàn cũ thì giữ nguyên, cho nhân viên xác nhận tình trạng thủ công
  hoặc thể hiện lịch sử cũ, không gán giờ bàn giao giả và không kéo mọi đơn cũ về chờ bàn giao.
- Record cũ không có hai ô dự kiến: null mặc định, không bắt nhập lại.
- Lưu hai trường mới xuyên suốt popup/draft → request snapshot → mọi pending → record →
  backup/restore/Chi tiết/CSV, giữ null/0 đúng nghĩa. Không làm mất sender/receiver/COD khi recovery.
- Dữ liệu nhiều tab và worker restart không mất batch; mở lại vẫn đúng danh sách chưa/đã bàn giao.
- Giữ nguyên người nhận nullable, nhận là CTV, bảng 7 cột, format tiền, clear form,
  địa chỉ cũ trước sáp nhập, API đọc sender và tự xác nhận hủy.

6. TEST NGHIỆM THU
- Tạo 3 đơn, bàn giao chọn 2 → 2 Đang giao, 1 Chờ bàn giao; phát sinh thêm đơn mới không vào batch cũ.
- Đợt hôm sau độc lập, timestamp hiển thị đúng qua nửa đêm Asia/Ho_Chi_Minh.
- Bàn giao không tự tăng cần trả/đã về/đã nhập kho và không đổi COD, badge tổng không đếm trùng.
- Batch chọn trước, có đơn mới/hủy/revision thay đổi trước commit: xử lý đúng snapshot/validation.
- Cancel trước/sau handover, hoàn tác nhầm, kết quả giao đã có, record legacy unknown.
- Click đôi, worker restart, partial failure nếu dùng, retry, reload, backup/restore giữ đúng batch/event.
- Hai ô null/null, 0/null, 1/null, null/'quần đen', qty âm/lẻ, tick rồi bỏ, đóng mở mới.
- Ghi chú hoàn không tự đổi hàng thực tế/COD. Kết quả giao một phần khác ghi chú vẫn ghi nhận đúng.
- Form saved → F9 → detail lỗi → recovery vẫn giữ hai trường dự kiến, sender/receiver/COD.
- Test gọi implementation thật/handler UI, không copy logic; phân biệt mock pass với POS thật.
- Không chạy request tạo/hủy hóa đơn thật để test.

BÀN GIAO
Triển khai code/demo/tests, cập nhật notes/README hướng dẫn bàn giao theo đợt và nhận hoàn.
Báo file thay đổi, kết quả tests và giới hạn. Không chỉ trả lời kế hoạch; không mở rộng cloud/app shipper.
```
