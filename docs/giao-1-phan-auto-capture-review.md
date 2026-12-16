# Review auto-capture sau commit b97baa6

Ngày kiểm tra: 14/12/2026. Phương pháp: đọc source, chạy test sẵn có và probe gọi implementation thật bằng Node/vm. Không tạo hóa đơn MISA hoặc sửa code sản phẩm.

## Kết luận

Chưa đủ điều kiện xác nhận tính năng hoạt động đúng. Luồng đơn giản được nối và test mô phỏng pass, nhưng còn lỗi có thể theo dõi nhầm giỏ hoặc mất dấu đơn khi kết quả thanh toán chưa rõ.

## Phát hiện

### P1 — Toggle chưa được liên kết chắc chắn với hóa đơn gửi đi

- `partial-delivery/misa-adapter.js:325`: chọn draft từ getActiveDraftKey tại lúc xử lý message, thay vì identity đã gắn với request khi gửi.
- `content/injected.js`: request message không mang draft identity; `content/content.js:2438` còn fallback `default` nếu selector không nhận diện POS.
- Cờ `draftRefIdVerified: false` không ngăn auto mode được bật.
- Probe với postMessage phân phối bằng task: gửi request từ draft-A đang OFF, chuyển sang draft-B đang ON trước khi message tới. Implementation trả `shouldTrack: true`, `draftKey: draft-B` cho hóa đơn của A.
- Nếu DOM thực tế không khớp selector thì các giỏ dùng chung `default`; response đơn cũ có thể reset toggle của đơn mới.
- Cần gắn intent với identity draft/RefID đã xác minh trước khi request gửi. Không đủ identity thì không auto trong tình huống đó, hiện thông báo/thêm thủ công. Không lấy active draft ở lúc message tới làm bằng chứng.

### P1 — Mất mạng bị coi là thanh toán thất bại và xóa pending

- `partial-delivery/misa-adapter.js:406`: mọi response không thỏa success, bao gồm networkError/malformed JSON, đi vào nhánh MISA_FAILED và xóa pending ở dòng 417.
- Request có thể đã được server lưu rồi mới mất response. Network error không chứng minh hóa đơn thất bại.
- Probe: pending trước network error = 1; outcome = MISA_FAILED; pending sau = 0.
- Cần phân biệt thất bại nghiệp vụ xác định với kết quả chưa rõ. Với kết quả chưa rõ, giữ RefID/intent, cho đọc lại hóa đơn để đối chiếu; không hướng dẫn thử thanh toán lại theo cách có thể tạo giao dịch lặp.

### P1 — Recovery sau reload khi đang thanh toán chưa đầy đủ

- requestContexts chỉ là Map trong controller. Reload mất liên kết request/response.
- `handleSaveSyncRequest()` có lưu `IN_FLIGHT_SAVE_SYNC`, nhưng `partial-delivery/ui.js:159` chỉ hiện recovery cho hai trạng thái MISA_SUCCEEDED_*.
- Nếu reload sau request được gửi, pending IN_FLIGHT còn trong DB nhưng không được đưa ra UI để đối chiếu. Toggle sessionStorage cũng có thể còn bật và được áp vào đơn tiếp theo dùng cùng key.
- Cần hiện pending chưa rõ kết quả và quy trình đối chiếu RefID sau reload; pending phải gắn với generation/identity của đơn, không tràn sang đơn mới. Test bằng tạo lại controller/UI và đọc cùng DB.

### P2 — fetch với URL object bị bỏ sót

- `content/injected.js:152`: URL chỉ được lấy từ string hoặc input.url. Native URL object dùng href, không có url.
- Probe `fetch(new URL(SAVE_SYNC_URL), {method:'POST', body})`: request gốc thành công, số bridge message = 0.
- Test hiện đặt tên fetch(string|URL|Request), nhưng chưa bao phủ trường hợp native URL thật.
- Cần chuẩn hóa URL object/Request/string và test riêng từng dạng. Mức ảnh hưởng thực tế phụ thuộc cách POS gọi fetch/XHR.

## Kết quả kiểm thử

- test_save_sync_auto_capture.js: 7/7 nhóm pass.
- test_partial_delivery.js: 10/10 nhóm pass.
- test_logic.js: pass.
- test_dom_simulation.js: pass.
- test_debt_export_logic.js: 8/8 pass.
- test_invoice_logic.js: không chạy hết, ENOENT do thiếu resp_thu_no.txt trong working tree. Git đã ghi nhận các fixture bị xóa trước review; không tự khôi phục hoặc sửa.
- Các test interceptor hiện không chạy nguyên content.js/DOM POS, dùng engine memory, và mock postMessage bằng microtask. Do đó kết quả xanh không chứng minh draft identity, timing trình duyệt thật hoặc IndexedDB/reload hoạt động đúng.

## Phần đã làm đúng trong đường đi đơn giản

- Parse UploadData hai lớp, dùng RefID từ request và RefNo từ response.
- Check Success/Code, đọc lại getdetail và đối chiếu các định danh có mặt.
- Chặn batch chưa có mapping, dedup theo key hóa đơn, có thông báo khi MISA thành công nhưng lưu/tải detail lỗi.
- Giữ luồng thêm thủ công.

## Điều kiện nghiệm thu tiếp theo

Sửa các lỗi trên, bổ sung regression test tái hiện trước/sau, kiểm tra luồng thật content.js → interceptor → bridge → controller → repository; sau đó quan sát đơn bán thật kế tiếp theo quy trình của shop. Không tạo giao dịch thật chỉ để test và không mô tả mock pass như đã chạy trên MISA thật.
