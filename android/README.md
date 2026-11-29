# NCT Downloader — app Android

App Android mở nhaccuatui.com và dùng lại code của extension
(`content.js`, `injected.js`, `tagger.js`, `content.css`, `_locales/`) để tải nhạc kèm đầy đủ meta,
ảnh bìa và file `.lrc`. Mỗi lần build, Gradle tự lấy các file đó từ thư mục cha (`../`).

## Hai bản build

| | `modern` | `legacy` |
|---|---|---|
| Nhân trình duyệt | WebView hệ thống | GeckoView 115 Lite nhúng trong app |
| Android | 5.0+ (cần WebView ≥ 80) | 4.4+ (dành cho máy Android 4.4) |
| Dung lượng APK | ~0,1 MB | ~58 MB (armeabi-v7a) |
| File | `NCT-Downloader-1.1.0.apk` | `NCT-Downloader-1.1.0-legacy.apk` |

Bản `modern` cài trên Android 4.4 sẽ hiện màn hình "Thiết bị chưa hỗ trợ" (WebView 4.4 là Chromium 30,
không chạy được ES module của NCT). Máy Android 4.4 dùng bản `legacy`.

Lưu ý bản `legacy`: GeckoView 115 đã hết hạn vá lỗi bảo mật, nên app chỉ cho mở trang NCT; link sang
trang khác được mở bằng trình duyệt của máy. Máy cần khoảng ≥ 1 GB RAM.

## Hành vi chung

- File lưu vào `Download/NCT Downloader/` (từ Android 10, thư mục Music không nhận file `.lrc`).
  File `.lrc` luôn cùng tên với file nhạc; nếu đã có `.lrc` cùng tên thì ghi đè.
- Chặn mọi link ép mở app NCT: `intent://`, `nhaccuatui://`, `market://`, CH Play / App Store,
  dịch vụ deep link (onelink, app.link, adjust…), đồng thời ẩn banner "Open NCT app" (`UrlPolicy.java`, `app-shim.js`).
- Tiếp quản nút ↓ gốc của NCT trên giao diện điện thoại; trang không có nút ↓ thì hiện nút tải nổi.

## Cấu trúc

| File | Vai trò |
|---|---|
| `app/src/main/java/.../NctActions.java` | Thao tác phía Android dùng chung (lưu file, cài đặt, hộp thoại, DownloadManager) |
| `app/src/main/java/.../MediaSaver.java` | Lưu file qua MediaStore (Android 10+) hoặc ghi trực tiếp (Android 9−) |
| `app/src/main/java/.../UrlPolicy.java` | Quy tắc điều hướng / chặn link mở app NCT |
| `app/src/main/assets/app-shim.js` | Thay thế API của extension: tải trong trang, ghi tag, gửi file theo khúc, tải playlist (dùng cho cả hai bản) |
| `app/src/modern/java/.../MainActivity.java`, `NctBridge.java` | Bản WebView: chèn script, cầu nối `addJavascriptInterface` có token |
| `app/src/legacy/java/.../MainActivity.java` | Bản GeckoView: nạp WebExtension có sẵn, nhận native messaging |
| `app/src/legacy/ext/` | `manifest.json` + `gecko-bridge.js` của WebExtension; Gradle ghép `bundle.js` (task `buildLegacyExt`) |
| `tools/make-icons.js` | Sinh toàn bộ icon (extension + Android, kể cả icon thích ứng/đơn sắc) từ một thiết kế gốc |

## Build

Cần JDK 17 và Android SDK (platform 35).

```
./gradlew assembleModernRelease assembleLegacyRelease
./gradlew assembleLegacyDebug -PlegacyAbi=x86      # bản legacy cho máy ảo x86
```

Bản release build ra **chưa ký** (`app/build/outputs/apk/<flavor>/release/app-*-release-unsigned.apk`). Ký bằng
khóa phát hành riêng:

```
powershell -ExecutionPolicy Bypass -File android\tools\sign-release.ps1
```

Lần đầu script tạo keystore ở `%LOCALAPPDATA%\nct-build\keys\nct-release.jks`; mật khẩu chỉ nhập trong terminal.
Phải sao lưu file này và mật khẩu: mất khóa thì không phát hành bản cập nhật được (người dùng sẽ phải gỡ app cũ).

Sinh lại icon (cần gói `@resvg/resvg-js`):

```
node android/tools/make-icons.js
```

Không đưa thư mục `android/` vào file zip của extension.
