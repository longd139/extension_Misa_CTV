# Prompt thay thế: cập nhật TỪ MISA, không sửa TRÊN MISA

Đính chính yêu cầu người dùng: sửa hóa đơn bằng giao diện MISA; extension chỉ đọc lại sau khi bấm cập nhật.
Tài liệu này THAY THẾ yêu cầu editor/mutation trong antigravity-inline-misa-invoice-editor-prompt.md
và antigravity-misa-partial-delivery-edit-prompt.md. Không tiếp tục triển khai write theo hai prompt đó.

```text
Sửa extension tại D:\FPT\project\support_cobodenim\toolCalcCTV.
Đọc AGENTS.md nếu có, git status/diff và implementation hiện tại; giữ các thay đổi không liên quan.
Không tự commit/push, không gọi request tạo/sửa/hủy hóa đơn MISA để test.

ĐÍNH CHÍNH MỤC TIÊU
Người dùng sửa/thêm/xóa sản phẩm trực tiếp trên MISA. Sau đó trong extension bấm
“Cập nhật từ MISA” MỘT LẦN: tra đúng hóa đơn, đọc dữ liệu mới và tự cập nhật bảng local.
Extension KHÔNG sửa hóa đơn MISA, không cần capture API sửa đơn và không có editor ghi lên MISA.

1. BỎ UI/ĐƯỜNG GHI ĐƯỢC THÊM NHẦM
- Thay “Sửa sản phẩm trên MISA”/“Cập nhật hóa đơn MISA” bằng button “Cập nhật từ MISA”.
- Bỏ panel editor, thêm/xóa sản phẩm, input sửa quantity hóa đơn, preview ghi,
  “Lưu thay đổi lên MISA”, “Hủy chỉnh sửa” và tìm sản phẩm chỉ phục vụ editor.
- Nút cập nhật chỉ chạy API đọc, có loading/chặn click lặp, thành công tự refresh bảng/list/tổng.
- Gỡ hoặc vô hiệu hóa route/service UI ghi sửa hóa đơn từ extension; không chỉ đổi nhãn button
  trong khi vẫn có thể gọi mutation cũ. Không xóa dữ liệu outbox/history cũ người dùng.
- Giữ interceptor đọc kết quả tạo mới/hủy và các chức năng Giao SG khác; không rollback cả repo.
- Nếu tồn tại outbox write chưa rõ kết quả, chỉ cho kiểm tra readback/recovery local,
  tuyệt đối không tự resend lúc cập nhật hoặc reload.

2. TRA ĐÚNG HÓA ĐƠN VÀ NORMALIZE
- Ưu tiên RefID đã lưu, xác minh company/branch/RefNo của record; đọc getdetail bằng adapter hiện có.
- Record chỉ có số HĐ: tra API đọc danh sách theo số chính xác và chi nhánh; nhiều kết quả phải
  phân biệt, không lấy hóa đơn mới nhất hoặc fuzzy tên khách/thời gian.
- Normalize footer object/array và tên mảng payment thực tế theo schema đã quan sát.
  Thiếu EditVersion/payment phức tạp không chặn việc ĐỌC cập nhật vì đây không phải ghi sửa.
- API đọc dùng session hiện tại; không lấy token/ID/version hardcode từ file mẫu.
- Lỗi mạng/hết phiên/response không hợp lệ/identity mismatch: giữ nguyên dữ liệu cũ,
  hiện lỗi ngắn và Thử lại; không biến lỗi đọc thành hủy hoặc xóa hết sản phẩm.

3. CẬP NHẬT LOCAL VÀ BẢO TOÀN HÀNG ĐÃ GIAO
- Lưu latestMisaSnapshot/version/time riêng, dùng nó cho bảng hóa đơn hiện tại và Giá HĐ.
- So sánh theo RefDetailID, sau đó stable identity được xác minh nếu thiếu; không gộp cùng SKU
  bỏ size hay xóa lịch sử một dòng vì MISA hiện không còn dòng đó.
- Đơn chưa bàn giao: cập nhật kế hoạch hàng gửi theo hóa đơn mới nếu chưa có giao/hoàn/nhập kho
  phụ thuộc, lưu event before/after và revision. Không làm mất thông tin giao SG đã khai báo.
- Đơn đã bàn giao: giữ snapshot hàng bàn giao/sentQty gốc, batchId/thời gian/người bàn giao.
  Sửa MISA không chứng minh shipper đã nhận thêm hàng hoặc shop đã nhận lại hàng.
- Ví dụ snapshot giao 2, MISA sửa còn 1: bảng cho thấy SL MISA hiện tại 1, đã giao gốc 2,
  chênh giảm 1 cần đối chiếu; KHÔNG ghi đè sentQty=1 và làm biến mất món còn ở shipper.
- Nếu người dùng đã báo accepted1/returnExpected1, giữ đúng số đó; cập nhật không cộng thêm
  một món chờ trả lần hai. Nếu chưa báo, cho phép ghi kết quả qua “Báo hoàn” hiện có;
  không tự xác định khách từ chối chỉ từ việc hóa đơn giảm số lượng.
- Dòng bị xóa trên MISA vẫn giữ trong phần đối soát hàng giao với nhãn “Không còn trên hóa đơn”
  nếu còn nghĩa vụ hoặc history; không hiển thị như dòng active của hóa đơn mới.
- Dòng thêm trên MISA sau bàn giao: hiện trong snapshot hóa đơn mới với “Chưa bàn giao bổ sung”,
  không tự sửa batch gốc/khẳng định đang ở shipper.
- Hiển thị rõ hai ý nghĩa quantity nếu cần trong bảng hoặc mục riêng: “SL trên MISA” và
  “SL đã bàn giao”; không giữ một bảng cũ không đổi khiến người dùng tưởng nút không hoạt động.
- Không auto accepted/received/restocked hoặc tự nhập kho khi đọc thấy giảm hàng.
- Reconcile sau refresh phải nhận biết snapshot mới đã đọc, không giữ cảnh báo stale/mismatch
  đã giải quyết; chênh lệch hàng thực tế chưa giải quyết vẫn có nhãn đúng, không lỗi “ghi MISA”.

4. GIÁ / COD / TRẠNG THÁI
- Giá hóa đơn cập nhật từ snapshot MISA mới. COD và phí ship extension giữ nguồn tách biệt;
  không âm thầm đổi COD 2.840.000 thành giá hóa đơn mới khi người dùng chỉ yêu cầu tải lại hóa đơn.
- Cột đang hiển thị COD phải tiếp tục ghi COD; có thể thêm dòng phụ Giá HĐ mới để người dùng
  thấy giá vừa cập nhật. Không đổi nhãn COD nhưng thay giá trị thành tổng hóa đơn.
- Sender snapshot lúc giao, receiver nullable/CTV là người nhận, ghi chú dự kiến hoàn giữ nguyên.
- Cancel policy terminal giữ như đã chốt; chỉ cập nhật cancelled nếu API đọc có trạng thái hủy
  được xác minh hoặc sự kiện hủy thành công đã có. Not-found/timeout không đủ tự suy hủy.
- Đơn confirmed cancelled vẫn read-only nghiệp vụ, có thể refresh dữ liệu đọc, không sống lại.
- Transaction local record+event+revision; refresh list/detail/count sau commit, chống stale request
  ghi đè snapshot mới từ thao tác khác. Cùng snapshot cập nhật lặp không nhân đôi event nghiệp vụ.

5. TEST / BÀN GIAO
- Button một click chỉ gọi đọc/tra cứu; spy mọi transport bảo đảm không gọi save-sync/addpoint/
  mutation API. Lưu ý API đọc danh sách có thể dùng POST nhưng không phải ghi dữ liệu.
- Footer object/array, payment nhiều loại, thiếu EditVersion: đọc vẫn được khi schema hợp lệ.
- Sửa trực tiếp MISA (fixture giả) quantity2→1/thêm/xóa dòng → refresh local thấy snapshot mới,
  đúng HĐ/tenant, giữ sentQty/batch/accepted/return/received/restock và COD đã khai báo.
- Chưa bàn giao vs đã bàn giao; hai dòng cùng SKU/khác size; line removed còn history;
  added line chưa được giao; click lặp không cộng nghĩa vụ trả lần hai.
- Lỗi mạng/hết phiên/not-found/response sai identity không xóa dữ liệu/giả hủy.
- Reload, revision conflict, nhiều tab và outbox cũ không phát mutation.
- Hồi quy hủy terminal, bàn giao, Báo hoàn/nhận hàng, receiver nullable, địa chỉ legacy, backup.
- Test gọi production code/handler UI; không tạo giao dịch MISA thật để test.
- Cập nhật demo/README/notes và ghi rõ yêu cầu editor ghi trước đây bị thay thế, không tái triển khai.
- Báo file thay đổi, tests đã chạy và phần nào chưa xác minh trên POS thật.
Triển khai thay đổi, không chỉ trả lời kế hoạch.
```
