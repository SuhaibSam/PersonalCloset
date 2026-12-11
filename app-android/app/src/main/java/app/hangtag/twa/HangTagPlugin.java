package app.hangtag.twa;

import android.Manifest;
import android.app.Activity;
import android.content.ClipData;
import android.content.ContentResolver;
import android.content.ContentUris;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.ColorFilter;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.graphics.PixelFormat;
import android.graphics.Rect;
import android.graphics.drawable.Drawable;
import android.media.ExifInterface;
import android.net.Uri;
import android.os.Build;
import android.provider.MediaStore;
import android.provider.Settings;
import android.util.Base64;
import android.util.Size;
import android.view.Window;
import androidx.annotation.NonNull;

import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import com.getcapacitor.JSArray;
import org.json.JSONObject;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * HangTag's own native features, used by the website running inside the app:
 *  - the photo gallery (permission, albums, thumbnails, reading a photo), like WhatsApp's attach screen
 *  - photos and links shared to HangTag from other apps ("Share → HangTag")
 */
@CapacitorPlugin(
    name = "HangTag",
    permissions = {
        @Permission(alias = "media", strings = { "android.permission.READ_MEDIA_IMAGES" }),
        @Permission(alias = "selected", strings = { "android.permission.READ_MEDIA_VISUAL_USER_SELECTED" }),
        @Permission(alias = "storage", strings = { Manifest.permission.READ_EXTERNAL_STORAGE })
    }
)
public class HangTagPlugin extends Plugin {

    private static final int THUMB = 320;
    private final ArrayList<Uri> sharedUris = new ArrayList<>();
    private String sharedText = null;

    @Override
    public void load() {
        // a share that started the app (later shares arrive through handleOnNewIntent)
        takeIntent(getActivity().getIntent(), false);
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        takeIntent(intent, true);
    }

    // ── Share → HangTag ──────────────────────────────────────────────────────

    private void takeIntent(Intent in, boolean tell) {
        if (in == null) return;
        String action = in.getAction();
        if (!Intent.ACTION_SEND.equals(action) && !Intent.ACTION_SEND_MULTIPLE.equals(action)) return;
        ArrayList<Uri> uris = new ArrayList<>();
        if (Intent.ACTION_SEND.equals(action)) {
            Uri u = in.getParcelableExtra(Intent.EXTRA_STREAM);
            if (u != null) uris.add(u);
        } else {
            ArrayList<Uri> list = in.getParcelableArrayListExtra(Intent.EXTRA_STREAM);
            if (list != null) uris.addAll(list);
        }
        ClipData clip = in.getClipData();
        if (uris.isEmpty() && clip != null) {
            for (int i = 0; i < clip.getItemCount(); i++) {
                Uri u = clip.getItemAt(i).getUri();
                if (u != null) uris.add(u);
            }
        }
        synchronized (sharedUris) {
            sharedUris.clear();
            sharedUris.addAll(uris.subList(0, Math.min(uris.size(), 10)));
            sharedText = uris.isEmpty() ? in.getStringExtra(Intent.EXTRA_TEXT) : null;
        }
        // handled: don't hand the same share over again (e.g. after rotating the phone)
        in.setAction(Intent.ACTION_MAIN);
        if (tell) notifyListeners("shared", new JSObject(), true);
    }

    /** Photos (ids) or text shared to HangTag that haven't been collected yet. Collecting clears them. */
    @PluginMethod
    public void takeShared(PluginCall call) {
        JSObject out = new JSObject();
        JSArray ids = new JSArray();
        synchronized (sharedUris) {
            for (Uri u : sharedUris) ids.put(u.toString());
            out.put("ids", ids);
            if (sharedText != null) out.put("text", sharedText);
            sharedUris.clear();
            sharedText = null;
        }
        call.resolve(out);
    }

    // ── Status bar and navigation bar ────────────────────────────────────────
    // The web app sits between the two system bars (Capacitor pads it natively), so the strips
    // behind the clock and the gesture bar are the window's own background, not the page.
    // setBars paints them to match HangTag's Light/Dark setting and picks icon colours that show
    // on them. The choice is saved, so the next launch starts with the right colours.

    static final String PREFS = "hangtag";
    static final String KEY_BARS = "bars";

    /** Light or dark bars to match the app's theme: { dark: boolean }. */
    // ── Home-screen widget (2.3+) ────────────────────────────────────────────

    /** What the widget shows: { days: [{ date: "YYYY-MM-DD", title, subtitle, image: base64 PNG or "" }] } (up to 2). */
    @PluginMethod
    public void setWidget(PluginCall call) {
        Context ctx = getContext();
        JSArray days = call.getArray("days", new JSArray());
        SharedPreferences.Editor ed = ctx.getSharedPreferences(HangTagWidget.PREFS, Context.MODE_PRIVATE).edit().clear();
        try {
            for (int i = 0; i < 2; i++) {
                File f = new File(ctx.getFilesDir(), "widget" + i + ".png");
                JSONObject d = i < days.length() ? days.getJSONObject(i) : null;
                if (d == null) { f.delete(); continue; }
                ed.putString("date" + i, d.optString("date", ""));
                ed.putString("title" + i, d.optString("title", ""));
                ed.putString("subtitle" + i, d.optString("subtitle", ""));
                String img = d.optString("image", "");
                if (img.isEmpty()) { f.delete(); continue; }
                byte[] bytes = Base64.decode(img, Base64.DEFAULT);
                try (FileOutputStream out = new FileOutputStream(f)) { out.write(bytes); }
                ed.putString("image" + i, f.getAbsolutePath());
            }
        } catch (Exception e) {
            call.reject("Couldn't update the widget: " + e.getMessage());
            return;
        }
        ed.putBoolean("set", call.getBoolean("signedIn", true)).apply();
        HangTagWidget.refresh(ctx);
        call.resolve();
    }

    @PluginMethod
    public void setBars(PluginCall call) {
        final boolean dark = Boolean.TRUE.equals(call.getBoolean("dark", false));
        getContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(KEY_BARS, dark ? "dark" : "light").apply();
        getActivity().runOnUiThread(() -> {
            applyBars(getActivity());
            call.resolve();
        });
    }

    /** Puts the saved bar colours back. Capacitor resets them on start and whenever the phone
     *  switches light/dark, so MainActivity calls this after both. */
    static void applyBars(Activity activity) {
        String saved = activity.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY_BARS, null);
        if (saved == null) return; // not opened yet: Capacitor follows the phone, which matches its strip
        boolean dark = saved.equals("dark");
        Window w = activity.getWindow();
        WindowInsetsControllerCompat c = WindowCompat.getInsetsController(w, w.getDecorView());
        c.setAppearanceLightStatusBars(!dark); // dark icons on a light strip, white icons on a dark one
        c.setAppearanceLightNavigationBars(!dark);
        // top strip = the page background, bottom strip = the tab bar
        w.getDecorView().setBackground(new BarsBackground(dark ? 0xFF12151D : 0xFFECEEF1, dark ? 0xFF1B1F2B : 0xFFFFFFFF));
    }

    /** Top half one colour, bottom half another; only the strips above and below the page show. */
    static final class BarsBackground extends Drawable {
        private final Paint top = new Paint(), bottom = new Paint();

        BarsBackground(int topColor, int bottomColor) {
            top.setColor(topColor);
            bottom.setColor(bottomColor);
        }

        @Override public void draw(@NonNull Canvas canvas) {
            Rect b = getBounds();
            canvas.drawRect(b.left, b.top, b.right, b.centerY(), top);
            canvas.drawRect(b.left, b.centerY(), b.right, b.bottom, bottom);
        }

        @Override public void setAlpha(int alpha) { }
        @Override public void setColorFilter(ColorFilter cf) { }
        @Override public int getOpacity() { return PixelFormat.OPAQUE; }
    }

    // ── Gallery permission ───────────────────────────────────────────────────

    /** "all", "limited" (Android 14+: only photos the person picked) or "none". */
    private String access() {
        if (Build.VERSION.SDK_INT >= 33) {
            if (getPermissionState("media") == PermissionState.GRANTED) return "all";
            if (Build.VERSION.SDK_INT >= 34 && getPermissionState("selected") == PermissionState.GRANTED) return "limited";
            return "none";
        }
        return getPermissionState("storage") == PermissionState.GRANTED ? "all" : "none";
    }

    @PluginMethod
    public void photoAccess(PluginCall call) {
        JSObject out = new JSObject();
        out.put("access", access());
        call.resolve(out);
    }

    /** Shows Android's "Allow HangTag to access photos?" (again, to change the selection on Android 14+). */
    @PluginMethod
    public void requestPhotoAccess(PluginCall call) {
        String[] aliases;
        if (Build.VERSION.SDK_INT >= 34) aliases = new String[] { "media", "selected" };
        else if (Build.VERSION.SDK_INT >= 33) aliases = new String[] { "media" };
        else aliases = new String[] { "storage" };
        requestPermissionForAliases(aliases, call, "photoAccessResult");
    }

    @PermissionCallback
    private void photoAccessResult(PluginCall call) {
        JSObject out = new JSObject();
        out.put("access", access());
        call.resolve(out);
    }

    /** Opens HangTag's page in the phone's settings (when access was turned off). */
    @PluginMethod
    public void openAppSettings(PluginCall call) {
        Intent i = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getContext().getPackageName()));
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(i);
        call.resolve();
    }

    // ── Albums and photos ────────────────────────────────────────────────────

    private Uri imagesUri() {
        return Build.VERSION.SDK_INT >= 29
            ? MediaStore.Images.Media.getContentUri(MediaStore.VOLUME_EXTERNAL)
            : MediaStore.Images.Media.EXTERNAL_CONTENT_URI;
    }

    /** Albums (Camera, Screenshots, WhatsApp Images…), newest first, with a cover thumbnail. */
    @PluginMethod
    public void albums(PluginCall call) {
        try {
            String[] cols = { MediaStore.Images.Media._ID, MediaStore.Images.Media.BUCKET_ID, MediaStore.Images.Media.BUCKET_DISPLAY_NAME };
            Map<String, JSObject> found = new LinkedHashMap<>();
            Map<String, Integer> counts = new LinkedHashMap<>();
            Map<String, Long> covers = new LinkedHashMap<>();
            int total = 0;
            try (Cursor c = getContext().getContentResolver().query(imagesUri(), cols, null, null, MediaStore.Images.Media.DATE_ADDED + " DESC")) {
                if (c != null) {
                    int iId = c.getColumnIndexOrThrow(MediaStore.Images.Media._ID);
                    int iBucket = c.getColumnIndexOrThrow(MediaStore.Images.Media.BUCKET_ID);
                    int iName = c.getColumnIndexOrThrow(MediaStore.Images.Media.BUCKET_DISPLAY_NAME);
                    while (c.moveToNext()) {
                        total++;
                        String bucket = c.getString(iBucket);
                        if (bucket == null) continue;
                        if (!found.containsKey(bucket)) {
                            JSObject a = new JSObject();
                            a.put("id", bucket);
                            String name = c.getString(iName);
                            a.put("name", name == null ? "Other" : name);
                            found.put(bucket, a);
                            covers.put(bucket, c.getLong(iId));
                            counts.put(bucket, 0);
                        }
                        counts.put(bucket, counts.get(bucket) + 1);
                    }
                }
            }
            JSArray list = new JSArray();
            for (Map.Entry<String, JSObject> e : found.entrySet()) {
                JSObject a = e.getValue();
                a.put("count", counts.get(e.getKey()));
                a.put("cover", thumbDataUrl(ContentUris.withAppendedId(imagesUri(), covers.get(e.getKey()))));
                list.put(a);
            }
            JSObject out = new JSObject();
            out.put("albums", list);
            out.put("total", total);
            call.resolve(out);
        } catch (Exception e) {
            call.reject("Couldn't read your albums: " + e.getMessage());
        }
    }

    /** A page of photos (newest first), optionally from one album, as small thumbnails. */
    @PluginMethod
    public void photos(PluginCall call) {
        String album = call.getString("album", null);
        int offset = Math.max(0, call.getInt("offset", 0));
        int limit = Math.max(1, Math.min(120, call.getInt("limit", 60)));
        try {
            String[] cols = { MediaStore.Images.Media._ID, MediaStore.Images.Media.DATE_ADDED };
            String where = album == null ? null : MediaStore.Images.Media.BUCKET_ID + " = ?";
            String[] args = album == null ? null : new String[] { album };
            JSArray items = new JSArray();
            int total = 0;
            try (Cursor c = getContext().getContentResolver().query(imagesUri(), cols, where, args, MediaStore.Images.Media.DATE_ADDED + " DESC")) {
                if (c != null) {
                    total = c.getCount();
                    int iId = c.getColumnIndexOrThrow(MediaStore.Images.Media._ID);
                    if (c.moveToPosition(offset)) {
                        do {
                            Uri u = ContentUris.withAppendedId(imagesUri(), c.getLong(iId));
                            String thumb = thumbDataUrl(u);
                            if (thumb == null) continue;
                            JSObject p = new JSObject();
                            p.put("id", u.toString());
                            p.put("thumb", thumb);
                            items.put(p);
                        } while (items.length() < limit && c.moveToNext());
                    }
                }
            }
            JSObject out = new JSObject();
            out.put("items", items);
            out.put("total", total);
            call.resolve(out);
        } catch (Exception e) {
            call.reject("Couldn't read your photos: " + e.getMessage());
        }
    }

    /** One photo, the right way up and at most `maxSide` px, as base64 JPEG. Works for gallery and shared photos. */
    @PluginMethod
    public void read(PluginCall call) {
        String id = call.getString("id");
        int maxSide = Math.max(256, Math.min(4096, call.getInt("maxSide", 2048)));
        if (id == null) { call.reject("No photo."); return; }
        try {
            byte[] jpg = shrink(Uri.parse(id), maxSide, 88);
            if (jpg == null) { call.reject("That photo couldn't be opened."); return; }
            JSObject out = new JSObject();
            out.put("data", Base64.encodeToString(jpg, Base64.NO_WRAP));
            out.put("mime", "image/jpeg");
            call.resolve(out);
        } catch (Exception e) {
            call.reject("That photo couldn't be opened: " + e.getMessage());
        }
    }

    // ── Helpers ──────────────────────────────────────────────────────────────

    private String thumbDataUrl(Uri uri) {
        try {
            Bitmap b;
            if (Build.VERSION.SDK_INT >= 29) {
                b = getContext().getContentResolver().loadThumbnail(uri, new Size(THUMB, THUMB), null);
            } else {
                b = MediaStore.Images.Thumbnails.getThumbnail(getContext().getContentResolver(), ContentUris.parseId(uri), MediaStore.Images.Thumbnails.MINI_KIND, null);
            }
            if (b == null) return null;
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            b.compress(Bitmap.CompressFormat.JPEG, 72, out);
            b.recycle();
            return "data:image/jpeg;base64," + Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP);
        } catch (Exception e) {
            return null;
        }
    }

    private byte[] shrink(Uri uri, int maxSide, int quality) throws Exception {
        ContentResolver cr = getContext().getContentResolver();
        BitmapFactory.Options bounds = new BitmapFactory.Options();
        bounds.inJustDecodeBounds = true;
        try (InputStream s = cr.openInputStream(uri)) {
            BitmapFactory.decodeStream(s, null, bounds);
        }
        if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return null;

        int sample = 1;
        while (Math.max(bounds.outWidth, bounds.outHeight) / (sample * 2) >= maxSide) sample *= 2;
        BitmapFactory.Options opts = new BitmapFactory.Options();
        opts.inSampleSize = sample;
        Bitmap bmp;
        try (InputStream s = cr.openInputStream(uri)) {
            bmp = BitmapFactory.decodeStream(s, null, opts);
        }
        if (bmp == null) return null;

        int rotation = 0;
        try (InputStream s = cr.openInputStream(uri)) {
            if (s != null) {
                int o = new ExifInterface(s).getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL);
                if (o == ExifInterface.ORIENTATION_ROTATE_90) rotation = 90;
                else if (o == ExifInterface.ORIENTATION_ROTATE_180) rotation = 180;
                else if (o == ExifInterface.ORIENTATION_ROTATE_270) rotation = 270;
            }
        } catch (Exception ignored) {
            // no orientation info
        }

        float scale = Math.min(1f, (float) maxSide / Math.max(bmp.getWidth(), bmp.getHeight()));
        if (rotation != 0 || scale < 1f) {
            Matrix m = new Matrix();
            m.postScale(scale, scale);
            m.postRotate(rotation);
            Bitmap turned = Bitmap.createBitmap(bmp, 0, 0, bmp.getWidth(), bmp.getHeight(), m, true);
            if (turned != bmp) bmp.recycle();
            bmp = turned;
        }
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        bmp.compress(Bitmap.CompressFormat.JPEG, quality, out);
        bmp.recycle();
        return out.toByteArray();
    }
}
