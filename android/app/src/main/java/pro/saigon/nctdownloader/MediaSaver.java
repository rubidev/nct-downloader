package pro.saigon.nctdownloader;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.media.MediaScannerConnection;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Lưu file vào Download/NCT Downloader.
 * - Android 10+ (API 29): MediaStore.Downloads, không cần quyền, tự đổi tên khi trùng.
 * - Android 9 trở xuống: ghi trực tiếp (cần WRITE_EXTERNAL_STORAGE) rồi báo media scanner.
 * Thư mục Download nhận mọi loại file nên .lrc nằm được cạnh file nhạc
 * (thư mục Music từ Android 10 chỉ nhận file âm thanh).
 */
final class MediaSaver {

    static final String FOLDER = "NCT Downloader";

    /** Máy không có bộ nhớ ngoài để lưu (vd máy ảo không có thẻ nhớ). */
    static final class StorageUnavailableException extends IOException {
        StorageUnavailableException() {
            super("External storage not mounted");
        }
    }

    private final Context context;
    private final Map<String, Session> sessions = new ConcurrentHashMap<>();

    private static final class Session {
        OutputStream out;
        Uri uri;        // API 29+
        File file;      // API < 29
        String mime;
    }

    MediaSaver(Context context) {
        this.context = context.getApplicationContext();
    }

    /** Bắt đầu ghi một file; trả về id phiên ghi. */
    String begin(String displayName, String mime) throws IOException {
        Session s = new Session();
        s.mime = mime;
        if (Build.VERSION.SDK_INT >= 29) {
            ContentValues v = new ContentValues();
            v.put(MediaStore.MediaColumns.DISPLAY_NAME, displayName);
            v.put(MediaStore.MediaColumns.MIME_TYPE, mime);
            v.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/" + FOLDER);
            v.put(MediaStore.MediaColumns.IS_PENDING, 1);
            ContentResolver r = context.getContentResolver();
            s.uri = r.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
            if (s.uri == null) throw new IOException("MediaStore insert failed");
            s.out = r.openOutputStream(s.uri);
            if (s.out == null) throw new IOException("Cannot open output stream");
        } else {
            // Không có bộ nhớ ngoài (thẻ nhớ/bộ nhớ dùng chung) đang gắn → không có chỗ lưu
            if (!Environment.MEDIA_MOUNTED.equals(Environment.getExternalStorageState())) {
                throw new StorageUnavailableException();
            }
            File dir = legacyDir();
            if (!dir.exists() && !dir.mkdirs()) throw new IOException("Cannot create " + dir);
            s.file = uniqueFile(dir, displayName);
            s.out = new FileOutputStream(s.file);
        }
        String id = UUID.randomUUID().toString();
        sessions.put(id, s);
        return id;
    }

    void append(String id, byte[] data) throws IOException {
        Session s = sessions.get(id);
        if (s == null) throw new IOException("Unknown session");
        s.out.write(data);
    }

    /** Hoàn tất; trả về tên file thật đã lưu (có thể đã được thêm " (1)" khi trùng). */
    String finish(String id) throws IOException {
        Session s = sessions.remove(id);
        if (s == null) throw new IOException("Unknown session");
        s.out.close();
        if (Build.VERSION.SDK_INT >= 29) {
            ContentValues v = new ContentValues();
            v.put(MediaStore.MediaColumns.IS_PENDING, 0);
            context.getContentResolver().update(s.uri, v, null, null);
            return queryName(s.uri);
        }
        MediaScannerConnection.scanFile(context, new String[]{s.file.getAbsolutePath()}, new String[]{s.mime}, null);
        return s.file.getName();
    }

    void abort(String id) {
        Session s = sessions.remove(id);
        if (s == null) return;
        try {
            s.out.close();
        } catch (IOException ignored) {
        }
        if (Build.VERSION.SDK_INT >= 29 && s.uri != null) {
            context.getContentResolver().delete(s.uri, null, null);
        } else if (s.file != null) {
            //noinspection ResultOfMethodCallIgnored
            s.file.delete();
        }
    }

    /**
     * Ghi file nhỏ (.lrc/.txt) và GHI ĐÈ nếu đã có file cùng tên do app tạo.
     * File lời cùng tên với file nhạc là lời của cùng bài; nếu để MediaStore tự đổi tên thì
     * với loại file nó không biết (vd .lrc) tên sẽ thành "Bài.lrc (1)" → trình phát không nhận.
     */
    String replaceBytes(String displayName, String mime, byte[] data) throws IOException {
        if (Build.VERSION.SDK_INT >= 29) {
            ContentResolver r = context.getContentResolver();
            Cursor c = r.query(MediaStore.Downloads.EXTERNAL_CONTENT_URI,
                    new String[]{MediaStore.MediaColumns._ID},
                    MediaStore.MediaColumns.DISPLAY_NAME + "=? AND " + MediaStore.MediaColumns.RELATIVE_PATH + "=?",
                    new String[]{displayName, Environment.DIRECTORY_DOWNLOADS + "/" + FOLDER + "/"}, null);
            Uri existing = null;
            if (c != null) {
                try {
                    if (c.moveToFirst()) {
                        existing = android.content.ContentUris.withAppendedId(MediaStore.Downloads.EXTERNAL_CONTENT_URI, c.getLong(0));
                    }
                } finally {
                    c.close();
                }
            }
            if (existing != null) {
                try (OutputStream out = r.openOutputStream(existing, "wt")) {
                    if (out == null) throw new IOException("Cannot open " + existing);
                    out.write(data);
                }
                return displayName;
            }
            return saveBytes(displayName, mime, data);
        }
        if (!Environment.MEDIA_MOUNTED.equals(Environment.getExternalStorageState())) {
            throw new StorageUnavailableException();
        }
        File dir = legacyDir();
        if (!dir.exists() && !dir.mkdirs()) throw new IOException("Cannot create " + dir);
        File f = new File(dir, displayName);
        try (OutputStream out = new FileOutputStream(f, false)) {
            out.write(data);
        }
        MediaScannerConnection.scanFile(context, new String[]{f.getAbsolutePath()}, new String[]{mime}, null);
        return f.getName();
    }

    /** Ghi trọn một file nhỏ thành file mới (tự đổi tên khi trùng). */
    String saveBytes(String displayName, String mime, byte[] data) throws IOException {
        String id = begin(displayName, mime);
        try {
            append(id, data);
            return finish(id);
        } catch (IOException e) {
            abort(id);
            throw e;
        }
    }

    @SuppressWarnings("deprecation")
    static File legacyDir() {
        return new File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS), FOLDER);
    }

    private String queryName(Uri uri) {
        Cursor c = context.getContentResolver().query(uri,
                new String[]{MediaStore.MediaColumns.DISPLAY_NAME}, null, null, null);
        if (c == null) return null;
        try {
            return c.moveToFirst() ? c.getString(0) : null;
        } finally {
            c.close();
        }
    }

    private static File uniqueFile(File dir, String name) {
        File f = new File(dir, name);
        if (!f.exists()) return f;
        int dot = name.lastIndexOf('.');
        String base = dot > 0 ? name.substring(0, dot) : name;
        String ext = dot > 0 ? name.substring(dot) : "";
        for (int i = 1; ; i++) {
            f = new File(dir, base + " (" + i + ")" + ext);
            if (!f.exists()) return f;
        }
    }
}
