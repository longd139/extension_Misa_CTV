# Quy tắc phát triển repo `toolCalcCTV`

## Quản lý phiên bản (Extension Versioning)
- Mỗi đợt bàn giao có thay đổi code, tính năng hoặc sửa lỗi **phải**:
  1. Đọc `version` hiện tại trong `manifest.json` và tăng số patch lên **một lần** cho đợt bàn giao đó (giữ định dạng version số hợp lệ của Chrome Manifest V3, không hạ version, không đổi `manifest_version`). Nếu có `version_name`, cập nhật nhất quán.
  2. Cập nhật `CHANGELOG.md` với phiên bản mới, ngày theo múi giờ `Asia/Ho_Chi_Minh`, mô tả ngắn thay đổi và kiểm tra đã chạy.
  3. Báo rõ `phiên bản cũ → mới` trong tóm tắt bàn giao.
- **Không** tăng version khi chỉ sửa tài liệu/ghi chú không đổi code thực thi.
- **Không** tăng version theo từng file, từng lần chạy test hay từng lần retry.
