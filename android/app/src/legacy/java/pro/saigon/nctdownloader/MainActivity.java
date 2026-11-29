package pro.saigon.nctdownloader;

import android.Manifest;
import android.app.Activity;
import android.app.DownloadManager;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.util.Log;
import android.view.Menu;
import android.view.MenuItem;
import android.widget.Toast;

import org.json.JSONObject;
import org.mozilla.geckoview.AllowOrDeny;
import org.mozilla.geckoview.GeckoResult;
import org.mozilla.geckoview.GeckoRuntime;
import org.mozilla.geckoview.GeckoRuntimeSettings;
import org.mozilla.geckoview.GeckoSession;
import org.mozilla.geckoview.GeckoView;
import org.mozilla.geckoview.WebExtension;

import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Bản legacy: nhúng GeckoView 115 Lite để chạy trang NCT trên cả Android 4.4
 * (WebView hệ thống của 4.4 chỉ là Chromium 30, không chạy được ES module của NCT).
 *
 * Code của extension (content.js, tagger.js, app-shim.js) chạy dưới dạng WebExtension có sẵn
 * trong app (assets/legacy-ext, do Gradle ghép), còn injected.js chạy trong trang. Các thao tác
 * lưu file gửi về đây qua native messaging (tên ứng dụng "nctapp").
 */
public class MainActivity extends Activity {

    private static final String TAG = "NctLegacy";
    static final String HOME = "https://www.nhaccuatui.com/";
    private static final String EXT_URI = "resource://android/assets/legacy-ext/";
    private static final String EXT_ID = "nct-app@saigon.pro";
    private static final String NATIVE_APP = "nctapp";

    private static GeckoRuntime runtime; // mỗi tiến trình chỉ được tạo 1 GeckoRuntime

    private GeckoSession session;
    private NctActions actions;
    private boolean canGoBack;
    private final ExecutorService io = Executors.newSingleThreadExecutor(); // ghi file tuần tự, ngoài luồng UI

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        if (Build.VERSION.SDK_INT >= 23 && Build.VERSION.SDK_INT <= 28
                && checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{Manifest.permission.WRITE_EXTERNAL_STORAGE}, 1);
        }

        actions = new NctActions(this, null);
        GeckoView view = new GeckoView(this);
        setContentView(view);

        if (runtime == null) {
            runtime = GeckoRuntime.create(getApplicationContext(), new GeckoRuntimeSettings.Builder()
                    .consoleOutput(BuildConfig.DEBUG)
                    .remoteDebuggingEnabled(BuildConfig.DEBUG)
                    .build());
        }

        session = new GeckoSession();
        session.setNavigationDelegate(navigation);
        session.open(runtime);
        view.setSession(session);

        final String start = startUrl(getIntent());
        runtime.getWebExtensionController().ensureBuiltIn(EXT_URI, EXT_ID).accept(
                ext -> {
                    session.getWebExtensionController().setMessageDelegate(ext, messages, NATIVE_APP);
                    session.loadUri(start);
                },
                err -> {
                    Log.e(TAG, "Không nạp được extension", err);
                    session.loadUri(start);
                });
    }

    private static String startUrl(Intent intent) {
        Uri data = intent != null ? intent.getData() : null;
        return data != null && UrlPolicy.isNctUrl(data.toString()) ? data.toString() : HOME;
    }

    // ---------- Native messaging từ content script ----------

    private final WebExtension.MessageDelegate messages = new WebExtension.MessageDelegate() {
        @Override
        public GeckoResult<Object> onMessage(String nativeApp, Object message, WebExtension.MessageSender sender) {
            // Chỉ nhận tin từ extension của app, chạy trên trang NCT
            if (!(message instanceof JSONObject) || sender.webExtension == null
                    || !EXT_ID.equals(sender.webExtension.id) || !UrlPolicy.isNctUrl(sender.url)) {
                return null;
            }
            final JSONObject m = (JSONObject) message;
            final String cmd = m.optString("cmd");

            if ("confirm".equals(cmd)) {
                final GeckoResult<Object> result = new GeckoResult<>();
                actions.confirm(m.optString("message"), ok -> result.complete(ok));
                return result;
            }
            if ("toast".equals(cmd)) {
                actions.toast(m.optString("message"));
                return GeckoResult.fromValue(true);
            }

            final GeckoResult<Object> result = new GeckoResult<>();
            io.execute(() -> {
                try {
                    result.complete(handle(cmd, m));
                } catch (Throwable t) {
                    Log.w(TAG, "native message " + cmd, t);
                    result.completeExceptionally(t);
                }
            });
            return result;
        }
    };

    private Object handle(String cmd, JSONObject m) {
        switch (cmd) {
            case "getSettings":
                return actions.settingsJson();
            case "beginFile":
                return actions.beginFile(m.optString("name"), m.optString("mime"));
            case "appendBase64":
                return actions.appendBase64(m.optString("id"), m.optString("b64"));
            case "finishFile":
                return actions.finishFile(m.optString("id"));
            case "abortFile":
                actions.abortFile(m.optString("id"));
                return true;
            case "saveText":
                return actions.saveText(m.optString("name"), m.optString("content"));
            case "downloadUrl":
                return actions.downloadUrl(m.optString("url"), m.optString("name"), m.optString("mime"), null);
            default:
                return false;
        }
    }

    // ---------- Điều hướng ----------

    private final GeckoSession.NavigationDelegate navigation = new GeckoSession.NavigationDelegate() {
        @Override
        public GeckoResult<AllowOrDeny> onLoadRequest(GeckoSession s, LoadRequest request) {
            String uri = request.uri;
            // Chặn mọi link ép mở app NCT (intent://, nhaccuatui://, CH Play, deep link…)
            if (UrlPolicy.isBlocked(uri)) return GeckoResult.fromValue(AllowOrDeny.DENY);
            // GeckoView 115 không còn được vá bảo mật → chỉ cho mở trang NCT trong app,
            // trang khác (vd saigon.pro) mở bằng trình duyệt của máy
            String scheme = Uri.parse(uri).getScheme();
            if (("http".equals(scheme) || "https".equals(scheme)) && !UrlPolicy.isNctUrl(uri)) {
                openExternal(uri);
                return GeckoResult.fromValue(AllowOrDeny.DENY);
            }
            return GeckoResult.fromValue(AllowOrDeny.ALLOW);
        }

        @Override
        public void onCanGoBack(GeckoSession s, boolean value) {
            canGoBack = value;
        }
    };

    private void openExternal(String url) {
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
        } catch (ActivityNotFoundException ignored) {
        }
    }

    // ---------- Vòng đời ----------

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        if (session != null && intent != null && intent.getData() != null) session.loadUri(startUrl(intent));
    }

    @SuppressWarnings("deprecation")
    @Override
    public void onBackPressed() {
        if (session != null && canGoBack) {
            session.goBack();
        } else {
            super.onBackPressed();
        }
    }

    @Override
    protected void onDestroy() {
        if (session != null) session.close();
        io.shutdown();
        super.onDestroy();
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        if (grantResults.length > 0 && grantResults[0] != PackageManager.PERMISSION_GRANTED) {
            Toast.makeText(this, R.string.permission_needed, Toast.LENGTH_LONG).show();
        }
    }

    // ---------- Menu cài đặt (giống bản modern) ----------

    @Override
    public boolean onCreateOptionsMenu(Menu menu) {
        getMenuInflater().inflate(R.menu.main, menu);
        return true;
    }

    @Override
    public boolean onPrepareOptionsMenu(Menu menu) {
        SharedPreferences p = getSharedPreferences(NctActions.PREFS, Context.MODE_PRIVATE);
        MenuItem meta = menu.findItem(R.id.menu_full_meta);
        MenuItem lrc = menu.findItem(R.id.menu_auto_lrc);
        if (meta != null) meta.setChecked(p.getBoolean(NctActions.KEY_FULL_META, true));
        if (lrc != null) lrc.setChecked(p.getBoolean(NctActions.KEY_AUTO_LRC, true));
        return super.onPrepareOptionsMenu(menu);
    }

    @Override
    public boolean onOptionsItemSelected(MenuItem item) {
        SharedPreferences p = getSharedPreferences(NctActions.PREFS, Context.MODE_PRIVATE);
        int id = item.getItemId();
        if (id == R.id.menu_full_meta) {
            p.edit().putBoolean(NctActions.KEY_FULL_META, !item.isChecked()).apply();
            invalidateOptionsMenu();
            return true;
        } else if (id == R.id.menu_auto_lrc) {
            p.edit().putBoolean(NctActions.KEY_AUTO_LRC, !item.isChecked()).apply();
            invalidateOptionsMenu();
            return true;
        } else if (id == R.id.menu_downloads) {
            Toast.makeText(this, R.string.save_folder_hint, Toast.LENGTH_LONG).show();
            try {
                startActivity(new Intent(DownloadManager.ACTION_VIEW_DOWNLOADS));
            } catch (ActivityNotFoundException ignored) {
            }
            return true;
        } else if (id == R.id.menu_home) {
            session.loadUri(HOME);
            return true;
        } else if (id == R.id.menu_reload) {
            session.reload();
            return true;
        } else if (id == R.id.menu_about) {
            openExternal("https://saigon.pro");
            return true;
        }
        return super.onOptionsItemSelected(item);
    }
}
