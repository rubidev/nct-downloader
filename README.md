# NCT Downloader

Tải nhạc từ **nhaccuatui.com** ở chất lượng **Lossless FLAC / 320 kbps / 128 kbps**, kèm **đầy đủ thông tin bài hát**
(tên, ca sĩ, album, năm, thể loại, hãng phát hành, **ảnh bìa 1000×1000**) và **lời bài hát đồng bộ (.lrc)** — có sẵn
dưới dạng **app Android** và **extension cho trình duyệt** (Chrome, Edge, Brave, Cốc Cốc, Opera).

<p align="center">
  <img src="docs/icon-preview.png" alt="Icon NCT Downloader" width="720">
</p>

## ⬇️ Tải về

| Bản | Dành cho | Dung lượng | Tải |
|---|---|---|---|
| **App Android** | Android 5.0 trở lên | ~0,1 MB | [NCT-Downloader-1.1.0.apk](https://github.com/rubidev/nct-downloader/releases/download/v1.1.0/NCT-Downloader-1.1.0.apk) |
| **App Android (legacy)** | Android 4.4 KitKat, chip ARM (đa số máy) | ~58 MB | [NCT-Downloader-1.1.0-legacy.apk](https://github.com/rubidev/nct-downloader/releases/download/v1.1.0/NCT-Downloader-1.1.0-legacy.apk) |
| **App Android (legacy x86)** | Android 4.4, chip Intel x86 (vd Asus Zenfone 4/5/6) | ~70 MB | [NCT-Downloader-1.1.0-legacy-x86.apk](https://github.com/rubidev/nct-downloader/releases/download/v1.1.0/NCT-Downloader-1.1.0-legacy-x86.apk) |
| **Extension trình duyệt** | Chrome / Edge / Brave / Cốc Cốc / Opera | ~0,2 MB | [NCT-Downloader-extension-1.1.0.zip](https://github.com/rubidev/nct-downloader/releases/download/v1.1.0/NCT-Downloader-extension-1.1.0.zip) |

Tất cả bản phát hành: <https://github.com/rubidev/nct-downloader/releases>

> Máy Android 5.0+ dùng bản thường. Bản **legacy** nhúng sẵn nhân trình duyệt Gecko để chạy được trên Android 4.4
> (WebView của Android 4.4 quá cũ, không mở được trang NCT hiện tại).

## ✨ Tính năng

- **Tải từng bài** ngay trên trang NCT: nút ↓ của trang bài hát, nút tải ở từng dòng trong danh sách và trên thanh phát nhạc.
- **Chọn chất lượng** Lossless (FLAC), 320 kbps, 128 kbps — hiện sẵn dung lượng file.
- **Tải cả album / playlist / bảng xếp hạng** chỉ với một lần bấm, mỗi bài lấy chất lượng cao nhất có sẵn.
- **Ghi đầy đủ meta vào file** MP3 (ID3v2.3) và FLAC (Vorbis Comment): tên bài, ca sĩ, album, ca sĩ album, năm,
  thể loại, hãng phát hành, link bài hát, **ảnh bìa thật 1000×1000** (thay logo mặc định NCT gắn sẵn) và lời bài hát.
- **Lời bài hát**: xem lời đồng bộ ngay trong app, tải file **.lrc** (tự lưu cùng tên cạnh file nhạc) hoặc **.txt**.
- **Tên file chuẩn** `Tên bài - Ca sĩ.flac`, tự bỏ ký tự không hợp lệ.
- **App Android**: chặn các link ép mở app NCT / CH Play, ẩn banner mời cài app, giao diện Material 3.
- **Extension**: trình quản lý tải playlist riêng, chọn chất lượng từng bài, theo dõi tiến độ, sao chép link cho IDM/FDM.

<p align="center">
  <img src="docs/screenshot-quality-menu.png" alt="Menu chọn chất lượng" width="260">
  <img src="docs/screenshot-lyrics.png" alt="Xem lời bài hát" width="260">
  <img src="docs/screenshot-android44-album.png" alt="Tải cả album trên Android 4.4" width="260">
</p>

## 📱 Cài app Android

1. Tải file APK phù hợp ở bảng trên về điện thoại.
2. Mở file, cho phép **"Cài ứng dụng không rõ nguồn gốc"** nếu máy hỏi.
3. Mở **NCT Downloader**, vào bài hát hoặc album, bấm nút **↓** (có chấm xanh) để tải.
4. File được lưu trong **Download/NCT Downloader**. Menu ⋮ có tùy chọn bật/tắt ghi meta và tải kèm .lrc.

## 🧩 Cài extension cho trình duyệt

1. Tải và giải nén `NCT-Downloader-extension-1.1.0.zip`.
2. Mở `chrome://extensions` (hoặc `edge://extensions`), bật **Developer mode / Chế độ dành cho nhà phát triển**.
3. Bấm **Load unpacked / Tải tiện ích đã giải nén**, chọn thư mục vừa giải nén.
4. Vào [nhaccuatui.com](https://www.nhaccuatui.com) và bấm nút tải.

## 🛠️ Mã nguồn

```
├── manifest.json, service-worker.js     Extension (Manifest V3)
├── content.js, injected.js, tagger.js   Chèn nút tải, đọc dữ liệu trang, ghi tag ID3/FLAC
├── popup.*, download-popup.*, changelog.*, theme.css   Giao diện Material 3
├── _locales/                            Tiếng Việt / English
└── android/                             App Android (WebView + GeckoView), xem android/README.md
```

Build app Android (cần JDK 17 + Android SDK 35):

```
cd android
./gradlew assembleModernRelease assembleLegacyRelease
```

Chi tiết kiến trúc, cách ký APK và sinh icon: [android/README.md](android/README.md).

## ⚠️ Lưu ý

- Dự án không liên kết với NhacCuaTui. Chỉ dùng cho mục đích cá nhân, tôn trọng bản quyền của nghệ sĩ và đơn vị phát hành.
- Công cụ dựa trên giao diện web hiện tại của NCT; nếu NCT thay đổi trang, một số tính năng có thể ngừng hoạt động.
- Bản legacy dùng GeckoView 115 (đã ngừng nhận bản vá bảo mật), chỉ cho mở các trang của NCT trong app.

---

Phát triển bởi [saigon.pro](https://saigon.pro)
