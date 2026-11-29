package pro.saigon.nctdownloader;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.DownloadManager;
import android.content.Context;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Environment;
import android.util.Base64;
import android.util.Log;
import android.widget.Toast;

import org.json.JSONException;
import org.json.JSONObject;

import java.nio.charset.Charset;

/**
 * Các thao tác phía Android mà JS trong trang NCT gọi tới.
 * Dùng chung cho bản WebView (qua NctBridge / addJavascriptInterface)
 * và bản GeckoView (qua native messaging của WebExtension).
 */
final class NctActions {

    private static final String TAG = "NctActions";
    static final String PREFS = "nct_settings";
    static final String KEY_FULL_META = "full_meta";
    static final String KEY_AUTO_LRC = "auto_lrc";

    interface ConfirmCallback {
        void onResult(boolean ok);
    }

    private final Activity activity;
    private final MediaSaver saver;
    private final String userAgent;

    NctActions(Activity activity, String userAgent) {
        this.activity = activity;
        this.saver = new MediaSaver(activity);
        this.userAgent = userAgent;
    }

    String settingsJson() {
        SharedPreferences p = activity.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        try {
            return new JSONObject()
                    .put("fullMeta", p.getBoolean(KEY_FULL_META, true))
                    .put("autoLrc", p.getBoolean(KEY_AUTO_LRC, true))
                    .toString();
        } catch (JSONException e) {
            return "{}";
        }
    }

    String beginFile(String displayName, String mime) {
        try {
            return saver.begin(displayName, mime);
        } catch (MediaSaver.StorageUnavailableException e) {
            toast(activity.getString(R.string.storage_unavailable));
            return "";
        } catch (Exception e) {
            Log.w(TAG, "beginFile", e);
            return "";
        }
    }

    boolean appendBase64(String id, String b64) {
        try {
            saver.append(id, Base64.decode(b64, Base64.DEFAULT));
            return true;
        } catch (Exception e) {
            Log.w(TAG, "appendBase64", e);
            saver.abort(id);
            return false;
        }
    }

    String finishFile(String id) {
        try {
            String name = saver.finish(id);
            toast(activity.getString(R.string.saved_to, name));
            return new JSONObject().put("ok", true).put("name", name).toString();
        } catch (Exception e) {
            Log.w(TAG, "finishFile", e);
            saver.abort(id);
            return "{\"ok\":false}";
        }
    }

    void abortFile(String id) {
        saver.abort(id);
    }

    String saveText(String displayName, String content) {
        try {
            String mime = displayName.toLowerCase().endsWith(".txt") ? "text/plain" : "application/octet-stream";
            String name = saver.replaceBytes(displayName, mime, content.getBytes(Charset.forName("UTF-8")));
            return new JSONObject().put("ok", true).put("name", name).toString();
        } catch (Exception e) {
            Log.w(TAG, "saveText", e);
            return "{\"ok\":false}";
        }
    }

    /** Dự phòng khi không tải được trong trang: giao cho DownloadManager của Android (không ghi tag). */
    boolean downloadUrl(String url, String displayName, String mime, String cookie) {
        if (!Environment.MEDIA_MOUNTED.equals(Environment.getExternalStorageState())) {
            toast(activity.getString(R.string.storage_unavailable));
            return false;
        }
        try {
            DownloadManager dm = (DownloadManager) activity.getSystemService(Context.DOWNLOAD_SERVICE);
            DownloadManager.Request r = new DownloadManager.Request(Uri.parse(url));
            r.setMimeType(mime);
            r.setTitle(displayName);
            r.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
            r.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, MediaSaver.FOLDER + "/" + displayName);
            if (cookie != null) r.addRequestHeader("Cookie", cookie);
            if (userAgent != null) r.addRequestHeader("User-Agent", userAgent);
            dm.enqueue(r);
            toast(activity.getString(R.string.fallback_download, displayName));
            return true;
        } catch (Exception e) {
            Log.w(TAG, "downloadUrl", e);
            return false;
        }
    }

    void confirm(final String message, final ConfirmCallback cb) {
        activity.runOnUiThread(() -> new AlertDialog.Builder(activity)
                .setMessage(message)
                .setPositiveButton(R.string.confirm_ok, (d, w) -> cb.onResult(true))
                .setNegativeButton(R.string.confirm_cancel, (d, w) -> cb.onResult(false))
                .setOnCancelListener(d -> cb.onResult(false))
                .show());
    }

    void toast(final String message) {
        activity.runOnUiThread(() -> Toast.makeText(activity, message, Toast.LENGTH_SHORT).show());
    }
}
