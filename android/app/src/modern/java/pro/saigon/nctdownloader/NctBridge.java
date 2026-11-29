package pro.saigon.nctdownloader;

import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;

/**
 * Cầu nối JS → Android cho bản WebView (addJavascriptInterface).
 * Mọi hàm đều yêu cầu token ngẫu nhiên chỉ được truyền vào khung chính của trang NCT,
 * nên iframe quảng cáo hay trang lạ trong WebView không gọi được.
 */
final class NctBridge {

    private final WebView web;
    private final String token;
    private final NctActions actions;

    NctBridge(NctActions actions, WebView web, String token) {
        this.actions = actions;
        this.web = web;
        this.token = token;
    }

    private boolean ok(String t) {
        return token.equals(t);
    }

    @JavascriptInterface
    public String getSettings(String t) {
        return ok(t) ? actions.settingsJson() : "{}";
    }

    @JavascriptInterface
    public String beginFile(String t, String displayName, String mime) {
        return ok(t) ? actions.beginFile(displayName, mime) : "";
    }

    @JavascriptInterface
    public boolean appendBase64(String t, String id, String b64) {
        return ok(t) && actions.appendBase64(id, b64);
    }

    @JavascriptInterface
    public String finishFile(String t, String id) {
        return ok(t) ? actions.finishFile(id) : "{\"ok\":false}";
    }

    @JavascriptInterface
    public void abortFile(String t, String id) {
        if (ok(t)) actions.abortFile(id);
    }

    @JavascriptInterface
    public String saveText(String t, String displayName, String content) {
        return ok(t) ? actions.saveText(displayName, content) : "{\"ok\":false}";
    }

    @JavascriptInterface
    public boolean downloadUrl(String t, String url, String displayName, String mime) {
        return ok(t) && actions.downloadUrl(url, displayName, mime, CookieManager.getInstance().getCookie(url));
    }

    @JavascriptInterface
    public void confirm(String t, final String message, final int callbackId) {
        if (!ok(t)) return;
        actions.confirm(message, value -> web.post(() -> web.evaluateJavascript(
                "window.__nctAppResolve&&window.__nctAppResolve(" + callbackId + "," + value + ")", null)));
    }

    @JavascriptInterface
    public void toast(String t, String message) {
        if (ok(t)) actions.toast(message);
    }
}
