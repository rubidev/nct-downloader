# Changelog

Tất cả các thay đổi đáng chú ý của dự án **NhacCuaTui (NCT) Downloader** được ghi lại tại tài liệu này.

Định dạng dựa trên [Keep a Changelog](https://keepachangelog.com/vi/1.0.0/) và tuân thủ [Semantic Versioning](https://semver.org/).

---

## [1.1.0] - 2026-10-25

### Thêm mới (Added)
- **Xem & Tải lời bài hát (Lyrics & Timed Lyric)**:
  - Tải file lời đồng bộ karaoke dạng `.lrc` chuẩn có timestamp chi tiết từng câu.
  - Tự động giải mã stream RC4 với khóa `Lyr1cjust4nct` độc quyền từ NCT API.
  - Tải file lời dạng văn bản thuần túy `.txt` sạch sẽ, dễ đọc trên mọi thiết bị.
  - Cửa sổ Modal xem trước lời bài hát hiện đại (Dark Glassmorphism) với 2 tab chuyển đổi: **Lời đồng bộ** & **Văn bản**.
  - Tích hợp nút sao chép nhanh 1-chạm vào bộ nhớ tạm (clipboard).
- **Menu chọn Lời bài hát tiện lợi**: Tích hợp tùy chọn Xem lời, Tải .LRC và Tải .TXT ngay trong menu dropdown chọn chất lượng của từng bài và thanh phát nhạc Player bar.
- **Tải hàng loạt Lời bài hát**: Bổ sung nút **Tải Lyric** trong cửa sổ Download Manager khi tải Album/Playlist hoặc BXH NCT, hỗ trợ tải lyric đồng thời cho các bài đã chọn.
- **Trang Changelog**: Tự động hiển thị trang `changelog.html` khi tiện ích được cập nhật lên phiên bản mới.

---

## [1.0.2] - 2026-10-25

### Thêm mới (Added)
- Hỗ trợ đa ngôn ngữ hoàn chỉnh (`_locales/vi` và `_locales/en`), tự động chuyển đổi theo ngôn ngữ trình duyệt.
- Tối ưu hóa cơ chế bắt link stream từ Nuxt 3 payload và Pinia store của NhacCuaTui.

---

## [1.0.1] - 2026-10-25

### Thêm mới (Added)
- Thêm menu dropdown chọn chất lượng âm thanh trực tiếp (128kbps, 320kbps, Lossless FLAC) khi bấm tải bài hát.
- Thêm tính năng sao chép link tải (đơn lẻ và hàng loạt) để import vào các trình tăng tốc tải file như IDM, FDM, Neat Download Manager.

---

## [1.0.0] - 2026-10-24

### Khởi tạo (Initial Release)
- Phát hành phiên bản đầu tiên của NhacCuaTui Downloader Extension:
  - Tải bài hát đơn lẻ trực tiếp từ danh sách phát và thanh player.
  - Tải toàn bộ Album và Playlist vào thư mục riêng.
  - Tải toàn bộ Bảng xếp hạng NCT.
  - Hỗ trợ tải các mức chất lượng âm thanh tiêu chuẩn và Lossless.
