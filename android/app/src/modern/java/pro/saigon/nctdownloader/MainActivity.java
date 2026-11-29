package pro.saigon.nctdownloader;

import android.Manifest;
import android.annotation.SuppressLint;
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
import android.util.TypedValue;
import android.view.Gravity;
import android.view.Menu;
import android.view.MenuItem;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.security.SecureRandom;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

public class MainActivity extends Activity {

    static final String HOME = "https://www.nhaccuatui.com/";
    /** Trang NCT dùng ES module + toán tử ??, cần Chromium 80 trở lên. */
    static final int MIN_WEBVIEW_MAJOR = 80;

    private WebView web;
    private String token;
    private String injectScript;
    private String defaultUa = "";

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        int major = webViewMajorVersion();
        if (major < MIN_WEBVIEW_MAJOR) {
            showUnsupported(major);
            return;
        }

        if (Build.VERSION.SDK_INT >= 23 && Build.VERSION.SDK_INT <= 28
                && checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{Manifest.permission.WRITE_EXTERNAL_STORAGE}, 1);
        }

        token = randomToken();
        setupWebView();

        if (savedInstanceState != null) {
            web.restoreState(savedInstanceState);
        } else {
            Uri data = getIntent() != null ? getIntent().getData() : null;
            web.loadUrl(data != null ? data.toString() : HOME);
        }
    }

    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
    private void setupWebView() {
        web = new WebView(this);
        setContentView(web);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setLoadWithOverviewMode(true);
        s.setUseWideViewPort(true);
        if (Build.VERSION.SDK_INT >= 21) {
            s.setMixedContentMode(WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE);
        }
        defaultUa = s.getUserAgentString();

        CookieManager cm = CookieManager.getInstance();
        cm.setAcceptCookie(true);
        if (Build.VERSION.SDK_INT >= 21) cm.setAcceptThirdPartyCookies(web, true);

        if (BuildConfig.DEBUG) WebView.setWebContentsDebuggingEnabled(true);

        web.addJavascriptInterface(new NctBridge(new NctActions(this, defaultUa), web, token), "NctApp");
        web.setWebChromeClient(new WebChromeClient());
        web.setWebViewClient(new WebViewClient() {
            @Override
            public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                if (isNctUrl(url)) view.evaluateJavascript(buildInjectScript(), null);
            }

            // Chặn mọi link ép mở app NCT (intent://, nhaccuatui://, CH Play, deep link…):
            // không mở trong app, cũng không chuyển sang app khác.
            @SuppressWarnings("deprecation")
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                return UrlPolicy.isBlocked(url);
            }
        });
    }

    static boolean isNctUrl(String url) {
        String host = url == null ? null : Uri.parse(url).getHost();
        return host != null && (host.equals("nhaccuatui.com") || host.endsWith(".nhaccuatui.com"));
    }

    // ---------- Ghép script chèn vào trang ----------

    private String buildInjectScript() {
        if (injectScript != null) return injectScript;
        String lang = Locale.getDefault().getLanguage().equals("vi") ? "vi" : "en";
        String messages = readAsset("ext/locales/" + lang + "/messages.json");
        String content = readAsset("ext/content.js")
                .replaceFirst("(?m)^new NctDownloader\\(\\)\\s*$", "__nctContent = new NctDownloader()");

        StringBuilder sb = new StringBuilder(200_000);
        sb.append("(function(){\n")
                .append("if (window.__nctAppLoaded) return; window.__nctAppLoaded = true;\n")
                .append("var __NCT_TOKEN = ").append(JSONObject.quote(token)).append(";\n")
                .append("var __NCT_LANG = ").append(JSONObject.quote(lang)).append(";\n")
                .append("var __NCT_VERSION = ").append(JSONObject.quote(BuildConfig.VERSION_NAME)).append(";\n")
                .append("var __NCT_MESSAGES = ").append(messages.isEmpty() ? "{}" : messages).append(";\n")
                .append("var __NCT_CSS = ").append(JSONObject.quote(readAsset("ext/content.css"))).append(";\n")
                .append(readAsset("ext/tagger.js")).append("\n;\n")
                .append(readAsset("ext/injected.js")).append("\n;\n")
                .append(readAsset("app-shim.js")).append("\n;\n")
                .append(content).append("\n;\n")
                .append("__nctAppStart();\n")
                .append("})();");
        injectScript = sb.toString();
        return injectScript;
    }

    private String readAsset(String path) {
        try (InputStream in = getAssets().open(path)) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[16384];
            int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            return out.toString("UTF-8");
        } catch (IOException e) {
            return "";
        }
    }

    private static String randomToken() {
        byte[] b = new byte[24];
        new SecureRandom().nextBytes(b);
        StringBuilder sb = new StringBuilder();
        for (byte x : b) sb.append(String.format(Locale.US, "%02x", x));
        return sb.toString();
    }

    // ---------- Kiểm tra WebView ----------

    private int webViewMajorVersion() {
        try {
            String ua = WebSettings.getDefaultUserAgent(this);
            Matcher m = Pattern.compile("Chrome/(\\d+)").matcher(ua);
            return m.find() ? Integer.parseInt(m.group(1)) : 0;
        } catch (Throwable t) {
            return -1; // không có WebView
        }
    }

    private void showUnsupported(int major) {
        setTitle(R.string.unsupported_title);
        int pad = (int) TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, 24, getResources().getDisplayMetrics());

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setGravity(Gravity.CENTER);
        root.setPadding(pad, pad, pad, pad);

        TextView msg = new TextView(this);
        msg.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16);
        msg.setGravity(Gravity.CENTER);
        String v = major > 0 ? String.valueOf(major) : "?";
        if (major < 0) {
            msg.setText(R.string.unsupported_no_webview);
        } else if (Build.VERSION.SDK_INT < 21) {
            msg.setText(getString(R.string.unsupported_old_android, Build.VERSION.RELEASE, v));
        } else {
            msg.setText(getString(R.string.unsupported_update_webview, v));
        }
        root.addView(msg, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));

        if (Build.VERSION.SDK_INT >= 21) {
            Button b = new Button(this);
            b.setText(R.string.unsupported_update_button);
            b.setOnClickListener(new View.OnClickListener() {
                @Override
                public void onClick(View view) {
                    openUrl("market://details?id=com.google.android.webview",
                            "https://play.google.com/store/apps/details?id=com.google.android.webview");
                }
            });
            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
            lp.topMargin = pad;
            root.addView(b, lp);
        }
        setContentView(root);
    }

    private void openUrl(String primary, String fallback) {
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(primary)));
        } catch (ActivityNotFoundException e) {
            if (fallback != null) {
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(fallback)));
                } catch (ActivityNotFoundException ignored) {
                }
            }
        }
    }

    // ---------- Vòng đời & điều hướng ----------

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        if (web != null && intent != null && intent.getData() != null) web.loadUrl(intent.getData().toString());
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        if (web != null) web.saveState(outState);
    }

    @SuppressWarnings("deprecation")
    @Override
    public void onBackPressed() {
        if (web != null && web.canGoBack()) {
            web.goBack();
        } else {
            super.onBackPressed();
        }
    }

    @Override
    protected void onDestroy() {
        if (web != null) {
            web.destroy();
            web = null;
        }
        super.onDestroy();
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        if (grantResults.length > 0 && grantResults[0] != PackageManager.PERMISSION_GRANTED) {
            Toast.makeText(this, R.string.permission_needed, Toast.LENGTH_LONG).show();
        }
    }

    // ---------- Menu cài đặt ----------

    @Override
    public boolean onCreateOptionsMenu(Menu menu) {
        if (web == null) return false;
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
            web.loadUrl(HOME);
            return true;
        } else if (id == R.id.menu_reload) {
            web.reload();
            return true;
        } else if (id == R.id.menu_about) {
            openUrl("https://saigon.pro", null);
            return true;
        }
        return super.onOptionsItemSelected(item);
    }
}
