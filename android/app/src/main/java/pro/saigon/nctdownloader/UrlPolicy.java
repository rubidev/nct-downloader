package pro.saigon.nctdownloader;

import android.net.Uri;

import java.util.Locale;

/**
 * Quy tắc điều hướng dùng chung cho bản WebView và bản GeckoView.
 * - Chỉ mở trong app các trang http/https.
 * - Chặn mọi link ép mở app NhacCuaTui: scheme riêng (intent://, nhaccuatui://, market://…),
 *   link sang cửa hàng ứng dụng và các dịch vụ chuyển hướng deep link.
 */
final class UrlPolicy {

    private UrlPolicy() {
    }

    /** Host của NCT (kể cả http://vinapay.nct.vn dùng để nhận diện thuê bao). */
    static boolean isNctHost(String host) {
        if (host == null) return false;
        host = host.toLowerCase(Locale.US);
        return host.equals("nhaccuatui.com") || host.endsWith(".nhaccuatui.com")
                || host.equals("nct.vn") || host.endsWith(".nct.vn");
    }

    static boolean isNctUrl(String url) {
        return url != null && isNctHost(Uri.parse(url).getHost());
    }

    /** true = không được mở (cả trong app lẫn chuyển sang app khác). */
    static boolean isBlocked(String url) {
        if (url == null) return true;
        Uri u = Uri.parse(url);
        String scheme = u.getScheme() == null ? "" : u.getScheme().toLowerCase(Locale.US);
        if (!scheme.equals("http") && !scheme.equals("https")) {
            // intent://, nhaccuatui://, nct://, market://, fb://… → không mở app nào cả
            return !scheme.equals("about") && !scheme.equals("data") && !scheme.equals("blob");
        }
        String host = u.getHost() == null ? "" : u.getHost().toLowerCase(Locale.US);
        String path = u.getPath() == null ? "" : u.getPath().toLowerCase(Locale.US);
        // Cửa hàng ứng dụng
        if (host.equals("play.google.com") || host.equals("market.android.com")
                || host.equals("apps.apple.com") || host.equals("itunes.apple.com")
                || host.endsWith("appgallery.huawei.com")) return true;
        // Dịch vụ chuyển hướng deep link / theo dõi cài đặt app
        if (host.endsWith("onelink.me") || host.endsWith(".app.link") || host.equals("app.link")
                || host.endsWith("adj.st") || host.endsWith("adjust.com") || host.endsWith("page.link")
                || host.endsWith("smart.link") || host.endsWith("go.link") || host.endsWith("branch.io")) return true;
        // Trang tải app của NCT
        return isNctHost(host) && (path.startsWith("/app") || path.contains("download-app") || path.contains("tai-app"));
    }
}
