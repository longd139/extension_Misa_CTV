# Prompt riêng: quản lý và hiển thị phiên bản extension

```text
Làm việc tại D:\FPT\project\support_cobodenim\toolCalcCTV.
Đọc AGENTS.md nếu có, git status/diff và hướng dẫn phát triển hiện có trước khi sửa.
Không ghi đè thay đổi người dùng, không tự commit/push.

CHỈ THỰC HIỆN YÊU CẦU PHIÊN BẢN
Phần xử lý hóa đơn hủy đã được triển khai. Không chạy lại prompt hủy, không thay đổi nghiệp vụ
MISA/Giao SG/bàn giao/nhận hoàn trong công việc này.

1. Đọc version hiện tại trong manifest.json và tăng patch một lần cho đợt này.
   Ví dụ hiện 1.0.0 thì đổi 1.0.1; nếu đã cao hơn thì tăng từ phiên bản thực tế, không hạ version.
   Giữ định dạng version số hợp lệ của Chrome Manifest V3, không đổi manifest_version.
   Nếu có version_name, cập nhật nhất quán với version thật.
2. Hiện phiên bản đang chạy ở header bảng quản lý Giao SG, ví dụ “Giao SG · v1.0.1”,
   và popup quản lý extension. Lấy từ chrome.runtime.getManifest().version, không hardcode.
   Escape/render text an toàn; không làm mất số chờ bàn giao/đang giao đang hiển thị.
   Demo chạy ngoài extension dùng fallback “Demo”, không báo một phiên bản giả.
3. Thêm hoặc cập nhật CHANGELOG.md: phiên bản mới, ngày theo Asia/Ho_Chi_Minh,
   mô tả ngắn việc hiển thị phiên bản và kiểm tra đã chạy. Không bịa test pass.
4. Ghi quy tắc vào hướng dẫn phát triển repo hiện có hoặc AGENTS.md phạm vi repo nếu chưa có
   hướng dẫn thích hợp: mỗi đợt bàn giao thay đổi code/tính năng/fix sau này phải tăng version
   manifest một lần, cập nhật changelog, báo cũ → mới. Chỉ sửa tài liệu không bắt buộc tăng.
   Không tăng theo từng file, lần test hoặc retry; không sửa hướng dẫn toàn máy ngoài repo.
5. Kiểm tra JSON manifest hợp lệ, version hợp lệ và lớn hơn trước, UI đọc động version,
   fallback demo không lỗi; chạy kiểm tra phù hợp với thay đổi nhỏ, không cần API MISA.
6. Bàn giao ngắn: phiên bản cũ → mới, file thay đổi, kiểm tra đã chạy, hướng dẫn:
   chrome://extensions → Reload đúng extension load từ thư mục repo này → F5 các tab MISA.
   Kiểm tra số version trên thẻ extension và header Giao SG khớp nhau.

Triển khai thay đổi ngay trong repo, không chỉ trả lời kế hoạch.
```
